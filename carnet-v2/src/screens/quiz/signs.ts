// Sign catalogue: one entry per drawable kind in SignArt. Codes follow the Spanish catalogue of signs.
export type SignGroup = "peligro" | "prohibición" | "obligación" | "indicación" | "fin";
export interface L2 { es: string; en: string }
export interface SignEntry {
  kind: string; code: string; group: SignGroup; name: L2; meaning: L2; truco?: L2;
  /** Example label for kinds that carry a number. */
  label?: string;
}

const E = (kind: string, code: string, group: SignGroup, name: [string, string], meaning: [string, string], truco?: [string, string], label?: string): SignEntry => ({
  kind, code, group, label,
  name: { es: name[0], en: name[1] }, meaning: { es: meaning[0], en: meaning[1] },
  ...(truco ? { truco: { es: truco[0], en: truco[1] } } : {}),
});


export const SIGN_GROUPS: SignGroup[] = ["peligro", "prohibición", "obligación", "indicación", "fin"];

export const SIGNS: SignEntry[] = [
  // Peligro
  E("inter", "P-1", "peligro", ["Intersección con prioridad", "Intersection with priority"],
    ["Cruce próximo en el que la vía principal (trazo grueso) tiene prioridad.", "A junction ahead where the main road (thick line) has priority."],
    ["El trazo grueso es tu vía: la fina cede.", "The thick line is the main road: the thin one gives way."]),
  E("glorieta", "P-4", "peligro", ["Intersección de circulación giratoria", "Roundabout ahead"],
    ["Glorieta próxima: reduce y cede el paso a quien ya circula por ella.", "Roundabout ahead: slow down and give way to traffic already in it."],
    ["Tres flechas en círculo: se gira en sentido contrario a las agujas del reloj.", "Three arrows in a circle: traffic goes counter-clockwise."]),
  E("curvader", "P-13a", "peligro", ["Curva peligrosa a la derecha", "Dangerous bend to the right"],
    ["Curva cerrada hacia la derecha: modera la velocidad antes de entrar.", "Sharp bend to the right: slow down before entering."]),
  E("curvaizq", "P-13b", "peligro", ["Curva peligrosa a la izquierda", "Dangerous bend to the left"],
    ["Curva cerrada hacia la izquierda: modera la velocidad antes de entrar.", "Sharp bend to the left: slow down before entering."]),
  E("curvas", "P-14a", "peligro", ["Curvas peligrosas, primera a la derecha", "Series of bends, first to the right"],
    ["Varias curvas seguidas, la primera hacia la derecha.", "Several bends in a row, the first to the right."]),
  E("resalto", "P-15a", "peligro", ["Resalto", "Hump in the road"],
    ["Elevación de la calzada: reduce para no perder el control.", "Raised section of road: slow down to keep control."]),
  E("estrecha", "P-17", "peligro", ["Estrechamiento de calzada", "Road narrows"],
    ["La calzada se estrecha por ambos lados: atención a quien venga de frente.", "The road narrows on both sides: watch for oncoming traffic."]),
  E("obras", "P-18", "peligro", ["Obras", "Road works"],
    ["Trabajos en la vía: reduce, hay operarios y maquinaria.", "Works on the road: slow down, workers and machinery ahead."],
    ["Fondo amarillo: señal temporal, manda sobre la permanente.", "Yellow background: temporary sign, it overrides the permanent one."]),
  E("peatones", "P-20", "peligro", ["Peatones", "Pedestrians"],
    ["Zona con presencia frecuente de peatones.", "Area where pedestrians are often present."]),
  E("ninos", "P-21", "peligro", ["Niños", "Children"],
    ["Proximidad de colegio o zona de juegos: modera y extrema la atención.", "Near a school or playground: slow down and take extra care."]),
  E("ciclistas", "P-22", "peligro", ["Ciclistas", "Cyclists"],
    ["Posible presencia de ciclistas en la calzada o cruzándola.", "Cyclists may be on or crossing the road."]),
  E("animales", "P-24", "peligro", ["Paso de animales en libertad", "Wild animals crossing"],
    ["Pueden cruzar animales salvajes: reduce, sobre todo al amanecer y al anochecer.", "Wild animals may cross: slow down, especially at dawn and dusk."]),
  E("ambos", "P-25", "peligro", ["Circulación en los dos sentidos", "Two-way traffic"],
    ["Tramo de calzada en que el tráfico va en ambos sentidos.", "A stretch where traffic runs in both directions."]),
  E("peligro", "P-50", "peligro", ["Otros peligros", "Other dangers"],
    ["Peligro sin señal propia: lee el panel complementario.", "A danger with no sign of its own: read the supplementary panel."],
    ["El signo de exclamación avisa de “algo más”.", "The exclamation mark warns of “something else”."]),

  // Prohibición
  E("ceda", "R-1", "prohibición", ["Ceda el paso", "Give way"],
    ["Debes ceder el paso a los vehículos de la vía a la que te incorporas.", "You must give way to traffic on the road you are joining."],
    ["Triángulo hacia abajo: tú estás “debajo”.", "Triangle pointing down: you are the one below."]),
  E("stop", "R-2", "prohibición", ["Detención obligatoria (STOP)", "Stop"],
    ["Para siempre del todo y cede el paso antes de continuar.", "Always come to a full stop and give way before going on."],
    ["Es la única señal octogonal.", "It is the only octagonal sign."]),
  E("cerrado", "R-100", "prohibición", ["Circulación prohibida", "No vehicles"],
    ["Prohibido el paso a todos los vehículos en ambos sentidos.", "No vehicles allowed in either direction."],
    ["Círculo rojo vacío: no pasa nadie.", "Empty red circle: nobody gets through."]),
  E("noentry", "R-101", "prohibición", ["Entrada prohibida", "No entry"],
    ["No puedes entrar por este sentido (es contramano).", "You may not enter from this direction (wrong way)."],
    ["La barra blanca “cierra la puerta”.", "The white bar “closes the door”."]),
  E("notruck", "R-106", "prohibición", ["Entrada prohibida a vehículos de mercancías", "No goods vehicles"],
    ["Prohibido el paso a camiones y vehículos destinados al transporte de mercancías.", "No lorries or other goods-carrying vehicles."]),
  E("max", "R-301", "prohibición", ["Velocidad máxima", "Maximum speed"],
    ["No puedes superar esa velocidad (km/h) desde la señal.", "You may not exceed that speed (km/h) from the sign onwards."],
    ["Rojo redondo = te prohíbo.", "Round red = I forbid."], "60"),
  E("noright", "R-302", "prohibición", ["Giro a la derecha prohibido", "No right turn"],
    ["Prohibido girar a la derecha en la próxima intersección.", "No turning right at the next junction."]),
  E("noleft", "R-303", "prohibición", ["Giro a la izquierda prohibido", "No left turn"],
    ["Prohibido girar a la izquierda en la próxima intersección.", "No turning left at the next junction."]),
  E("nouturn", "R-304", "prohibición", ["Media vuelta prohibida", "No U-turn"],
    ["Prohibido cambiar de sentido.", "You may not turn round."]),
  E("noadel", "R-305", "prohibición", ["Adelantamiento prohibido", "No overtaking"],
    ["Prohibido adelantar a vehículos de más de dos ruedas.", "No overtaking vehicles with more than two wheels."],
    ["El coche rojo es el que no puede pasar.", "The red car is the one that may not pass."]),
  E("noparkstop", "R-307", "prohibición", ["Parada y estacionamiento prohibidos", "No stopping"],
    ["No puedes parar ni estacionar ni un momento.", "You may neither stop nor park, not even briefly."],
    ["Dos rayas cruzadas: ni parar ni aparcar.", "Two crossed bars: no stopping, no parking."]),
  E("nopark", "R-308", "prohibición", ["Estacionamiento prohibido", "No parking"],
    ["Puedes parar un momento, pero no estacionar.", "You may stop briefly, but not park."],
    ["Una sola raya: solo se prohíbe aparcar.", "One bar: only parking is forbidden."]),

  // Obligación
  E("sentido", "R-400", "obligación", ["Sentido obligatorio", "Mandatory direction"],
    ["Debes seguir la dirección que indica la flecha.", "You must follow the direction the arrow shows."],
    ["Azul redondo = te obligo.", "Round blue = I oblige."]),
  E("paso", "R-401", "obligación", ["Paso obligatorio", "Pass this side"],
    ["Debes pasar por el lado que indica la flecha, rodeando un obstáculo.", "You must pass on the side the arrow shows, around an obstacle."]),
  E("rotonda", "R-402", "obligación", ["Intersección de sentido giratorio obligatorio", "Roundabout (mandatory direction)"],
    ["Debes circular por la glorieta en el sentido de las flechas.", "You must go round in the direction of the arrows."]),
  E("ciclovia", "R-407", "obligación", ["Vía ciclista", "Cycle track"],
    ["Vía reservada solo para bicicletas.", "Track reserved for bicycles only."]),
  E("min", "R-411", "obligación", ["Velocidad mínima", "Minimum speed"],
    ["Debes circular, como mínimo, a esa velocidad (km/h), salvo que lo impidan las circunstancias.", "You must drive at least at that speed (km/h) unless conditions prevent it."],
    ["Azul = obligo: ir más lento está prohibido.", "Blue = oblige: going slower is not allowed."], "60"),

  // Indicación
  E("autopista", "S-1", "indicación", ["Autopista", "Motorway"],
    ["Comienza una autopista: sin cruces ni acceso a fincas.", "A motorway begins: no crossings or private access."]),
  E("autovia", "S-1a", "indicación", ["Autovía", "Dual carriageway"],
    ["Comienza una autovía: calzadas separadas, con más accesos que una autopista.", "A dual carriageway begins: separate carriageways, with more access points than a motorway."]),
  E("pasopeat", "S-13", "indicación", ["Paso para peatones", "Pedestrian crossing"],
    ["Aquí hay un paso de peatones: detente si alguien cruza.", "A pedestrian crossing: stop if someone is crossing."]),
  E("parking", "S-17", "indicación", ["Estacionamiento", "Parking"],
    ["Lugar donde se permite estacionar.", "A place where parking is allowed."]),
  E("residencial", "S-28", "indicación", ["Calle residencial", "Residential street"],
    ["Zona de peatones con prioridad: máximo 20 km/h y los juegos están permitidos.", "Pedestrian priority area: 20 km/h maximum and play is allowed."]),
  E("zona30", "S-30", "indicación", ["Zona 30", "30 zone"],
    ["Zona en la que la velocidad máxima es 30 km/h.", "Zone where the speed limit is 30 km/h."]),
  E("carriles", "S-50", "indicación", ["Carriles de circulación", "Traffic lanes"],
    ["Indica los carriles de la calzada y el sentido de cada uno.", "Shows the lanes of the road and the direction of each."]),
  E("carrilbus", "S-51", "indicación", ["Carril reservado para autobuses", "Bus lane"],
    ["Carril exclusivo para autobuses (y otros que se indiquen).", "Lane for buses (and others shown)."]),
  E("acons", "—", "indicación", ["Velocidad aconsejada", "Recommended speed"],
    ["Velocidad recomendable en el tramo, no obligatoria.", "Advisable speed for the stretch, not mandatory."],
    ["Azul cuadrado = te informo o aconsejo.", "Blue square = I inform or advise."], "60"),

  // Fin de prohibición
  E("finprohib", "R-500", "fin", ["Fin de prohibiciones", "End of all prohibitions"],
    ["Terminan todas las prohibiciones impuestas por señales anteriores.", "All prohibitions set by earlier signs end here."],
    ["Barras grises oblicuas: se acabó.", "Grey diagonal bars: it is over."]),
  E("fin", "R-501", "fin", ["Fin de limitación de velocidad", "End of speed limit"],
    ["Termina el límite de velocidad que indicaba la señal.", "The speed limit shown ends here."], undefined, "40"),
  E("finadel", "R-502", "fin", ["Fin de prohibición de adelantar", "End of no overtaking"],
    ["Ya puedes adelantar de nuevo, si es seguro.", "You may overtake again, if it is safe."]),
];

export const SIGN_BY_KIND: Record<string, SignEntry> = Object.fromEntries(SIGNS.map((s) => [s.kind, s]));
