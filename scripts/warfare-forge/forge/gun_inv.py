"""Attachment list and inventory blocks (pure data, no bpy, so the asset library, the catalogue and the
icon/manifest tools can read it without Blender). Gun sizes live in each specs/guns/<id>.json "inv" block."""

ATTACHMENTS = ('red_dot', 'holo', 'scope_4x', 'scope_8x', 'suppressor', 'pistol_suppressor', 'compensator', 'muzzle_brake',
               'foregrip', 'angled_grip', 'bipod', 'torch', 'laser', 'heartbeat_sensor', 'ext_mag_rifle', 'drum_rifle',
               'ext_mag_pistol', 'ext_mag_sniper')

# Inventory block for every attachment, agreed with the inventory thread (sim/items.ts owns the game side).
# Rule: short pieces take 1 cell, long pieces 2 (every scope and can is 2x1), every mag is 1x2, the drum 2x2.
# mount = the gun socket it clips onto (socket_<mount>); fits = the gun classes that take it.
_ALL = ('pistol', 'smg', 'assault_rifle', 'shotgun', 'lmg', 'dmr', 'sniper')
_LONG = ('assault_rifle', 'smg', 'shotgun', 'lmg', 'dmr')
ATTACHMENT_INV = {
    'red_dot':           dict(w=1, h=1, mount='optic',  fits=_ALL, name='Red dot'),
    'holo':              dict(w=1, h=1, mount='optic',  fits=_LONG, name='Holo sight'),
    'scope_4x':          dict(w=2, h=1, mount='optic',  fits=('assault_rifle', 'lmg', 'dmr', 'sniper'), name='4x scope'),
    'scope_8x':          dict(w=2, h=1, mount='optic',  fits=('dmr', 'sniper'), name='8x scope'),
    'suppressor':        dict(w=2, h=1, mount='muzzle', fits=('assault_rifle', 'lmg', 'dmr', 'sniper'), name='Rifle suppressor'),
    'pistol_suppressor': dict(w=2, h=1, mount='muzzle', fits=('pistol', 'smg'), name='Pistol suppressor'),
    'compensator':       dict(w=1, h=1, mount='muzzle', fits=('pistol', 'smg', 'assault_rifle', 'shotgun', 'lmg', 'dmr'), name='Compensator'),
    'muzzle_brake':      dict(w=1, h=1, mount='muzzle', fits=('assault_rifle', 'lmg', 'dmr', 'sniper'), name='Muzzle brake'),
    'foregrip':          dict(w=1, h=1, mount='under',  fits=_LONG, name='Vertical foregrip'),
    'angled_grip':       dict(w=1, h=1, mount='under',  fits=('assault_rifle', 'smg', 'lmg', 'dmr'), name='Angled grip'),
    'bipod':             dict(w=2, h=1, mount='under',  fits=('lmg', 'dmr', 'sniper'), name='Bipod'),
    'torch':             dict(w=1, h=1, mount='side',   fits=_ALL, name='Weapon light'),
    'laser':             dict(w=1, h=1, mount='side',   fits=_ALL, name='Laser'),
    'heartbeat_sensor':  dict(w=1, h=1, mount='side',   fits=_ALL, name='Heartbeat sensor'),
    'ext_mag_rifle':     dict(w=1, h=2, mount='mag',    fits=('assault_rifle',), name='Extended rifle mag'),
    'drum_rifle':        dict(w=2, h=2, mount='mag',    fits=('assault_rifle', 'lmg'), name='Drum mag'),
    'ext_mag_pistol':    dict(w=1, h=2, mount='mag',    fits=('pistol', 'smg'), name='Extended pistol mag'),
    'ext_mag_sniper':    dict(w=1, h=2, mount='mag',    fits=('dmr', 'sniper'), name='Extended marksman mag'),
}
for _k, _v in ATTACHMENT_INV.items():
    _v.update(slot='attachment', stack=1)
assert set(ATTACHMENT_INV) == set(ATTACHMENTS)
