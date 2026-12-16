// One-tap mute for the places where sounds play (lesson header). Volume lives in Perfil > Ajustes.
import { Icon } from "./Icon";
import { play, setSfx, useSfxSettings } from "../app/sfx";
import { useStrings } from "../i18n";

const S = { es: { on: "Sonido activado", off: "Sonido desactivado" }, en: { on: "Sound on", off: "Sound off" } };

export function SoundToggle() {
  const { on } = useSfxSettings();
  const s = useStrings(S);
  return (
    <button type="button" className="btn btn-g snd-toggle" aria-pressed={on} aria-label={on ? s.on : s.off} title={on ? s.on : s.off}
      onClick={() => { setSfx({ on: !on }); if (!on) play("pick"); }}>
      <Icon name={on ? "sound" : "mute"} />
    </button>
  );
}
