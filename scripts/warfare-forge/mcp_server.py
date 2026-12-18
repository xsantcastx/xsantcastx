"""warfare-assets: the Warfare asset library as an MCP server (stdio, no dependencies).

Any agent working in this repo gets these tools through .mcp.json:
    search_assets    find assets by words, kind, category or tag
    get_asset        one asset: files, parts, lineage and its fully resolved spec
    asset_tree       an asset and every variant derived from it
    list_categories  the library's shelves and how many assets each holds
    list_pieces      env piece types (the code a new environment asset is built from) and their params
    derive_asset     copy an asset into a new variant: {"from": parent, "ops": [...]}, saved back in the library
    build_asset      build an asset into its GLB (and thumbnail), needs Blender-as-a-module ($WARFARE_BPY)

Run by hand:  python3 scripts/warfare-forge/mcp_server.py   (speaks JSON-RPC 2.0, one message per line)."""
import json
import os
import sys
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from forge import library  # noqa: E402

PROTOCOL = '2025-06-18'

OPS_HELP = ('ops is a list of edits applied in order to the parent: {"remove": [part, ...]}, {"keep": [part, ...]}, '
            '{"params": {...}} (piece params), {"materials": {key: {kind, color, wear, dirt, blood, soot, ...}}}, '
            '{"scale": [x, y, z]}, {"seed": n}, {"texture": 512|1024}. Part names come from get_asset (parts).')

TOOLS = [
    {'name': 'search_assets', 'description': 'Search the Warfare asset library (walls, ground slabs, props, lights, items, characters, guns). '
                                             'Words must all match the id, tags, category or description.',
     'inputSchema': {'type': 'object', 'properties': {
         'query': {'type': 'string', 'description': 'words, e.g. "crate open" or "lamp docks"'},
         'kind': {'type': 'string', 'enum': ['env', 'item', 'character', 'gun', 'attachment', 'base', 'loadout']},
         'category': {'type': 'string', 'description': 'prefix, e.g. "props" or "structure/walls"'},
         'tag': {'type': 'string'}, 'limit': {'type': 'integer', 'default': 30}}}},
    {'name': 'get_asset', 'description': 'Everything about one asset: GLB path, thumbnail, parts you can remove, lineage, light, footprint, and the resolved spec.',
     'inputSchema': {'type': 'object', 'properties': {'id': {'type': 'string'}}, 'required': ['id']}},
    {'name': 'asset_tree', 'description': 'An asset and every variant derived from it, as an indented list.',
     'inputSchema': {'type': 'object', 'properties': {'id': {'type': 'string'}}, 'required': ['id']}},
    {'name': 'list_categories', 'description': 'The library shelves (categories) and how many assets each holds.',
     'inputSchema': {'type': 'object', 'properties': {}}},
    {'name': 'list_pieces', 'description': 'Environment piece types (code in forge/env.py) with their params: what a brand-new env asset can be built from.',
     'inputSchema': {'type': 'object', 'properties': {}}},
    {'name': 'derive_asset', 'description': 'Copy an existing asset into a new variant and save it back into the library (a new spec file next to its parent). '
                                            + OPS_HELP + ' Then call build_asset to make its GLB.',
     'inputSchema': {'type': 'object', 'properties': {
         'from': {'type': 'string', 'description': 'parent asset id'},
         'id': {'type': 'string', 'description': 'new id, lower_snake_case, e.g. crate_wood_bloody'},
         'ops': {'type': 'array', 'items': {'type': 'object'}},
         'tags': {'type': 'array', 'items': {'type': 'string'}},
         'about': {'type': 'string', 'description': 'one line: what it is and where it is used'},
         'solid': {'type': ['string', 'null'], 'description': 'override: "wall", "crate" or null (walk-through)'}},
         'required': ['from', 'id', 'ops']}},
    {'name': 'build_asset', 'description': 'Build an asset into its game GLB (and catalogue thumbnail for env assets) with the Forge. '
                                           'Needs Blender-as-a-module at $WARFARE_BPY (default /tmp/bpyenv/bin/python; setup in scripts/warfare-forge/README.md).',
     'inputSchema': {'type': 'object', 'properties': {'id': {'type': 'string'}}, 'required': ['id']}},
]


def call(name, args):
    if name == 'search_assets':
        hits = library.search(args.get('query', ''), kind=args.get('kind'), category=args.get('category'),
                              tag=args.get('tag'), limit=args.get('limit', 30))
        return [{k: e.get(k) for k in ('id', 'kind', 'category', 'tags', 'about', 'glb', 'built', 'thumb', 'from')} for e in hits]
    if name == 'get_asset':
        return library.get(args['id'])
    if name == 'asset_tree':
        kids = {}
        for e in library.load_registry():
            if e.get('from'):
                kids.setdefault(e['from'], []).append(e['id'])
        lines = []

        def walk(i, d):
            lines.append('  ' * d + i)
            for k in sorted(kids.get(i, [])):
                walk(k, d + 1)
        walk(args['id'], 0)
        return '\n'.join(lines)
    if name == 'list_categories':
        return library.categories()
    if name == 'list_pieces':
        return library.pieces()
    if name == 'derive_asset':
        extra = {'solid': args['solid']} if 'solid' in args else None
        path = library.derive(args['from'], args['id'], args['ops'], args.get('tags'), args.get('about'), extra)
        return {'saved': os.path.relpath(path, library.ROOT), 'asset': library.get(args['id']),
                'next': f"build_asset {{\"id\": \"{args['id']}\"}}"}
    if name == 'build_asset':
        import assets
        return assets.build(args['id'])
    raise KeyError(f'unknown tool {name}')


def reply(msg_id, result=None, error=None):
    out = {'jsonrpc': '2.0', 'id': msg_id}
    if error is not None:
        out['error'] = error
    else:
        out['result'] = result
    sys.stdout.write(json.dumps(out) + '\n')
    sys.stdout.flush()


def handle(msg):
    method, mid = msg.get('method'), msg.get('id')
    if mid is None:
        return  # notifications (initialized, cancelled): nothing to say
    if method == 'initialize':
        reply(mid, {'protocolVersion': msg.get('params', {}).get('protocolVersion', PROTOCOL),
                    'capabilities': {'tools': {}},
                    'serverInfo': {'name': 'warfare-assets', 'version': '1.0.0'},
                    'instructions': 'The XsantcastX Warfare asset library. Search before you make anything; derive a variant '
                                    'from the closest asset instead of starting from scratch; build what you derive.'})
    elif method == 'ping':
        reply(mid, {})
    elif method == 'tools/list':
        reply(mid, {'tools': TOOLS})
    elif method == 'tools/call':
        p = msg.get('params', {})
        try:
            res = call(p.get('name'), p.get('arguments') or {})
            text = res if isinstance(res, str) else json.dumps(res, indent=1)
            reply(mid, {'content': [{'type': 'text', 'text': text}], 'isError': False})
        except Exception as e:  # tool errors go back to the agent, not the transport
            reply(mid, {'content': [{'type': 'text', 'text': f'{type(e).__name__}: {e}'}], 'isError': True})
    else:
        reply(mid, error={'code': -32601, 'message': f'method not found: {method}'})


def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            handle(json.loads(line))
        except Exception:
            traceback.print_exc(file=sys.stderr)


if __name__ == '__main__':
    main()
