// Tap-to-define glossary: Spain-specific and technical driving words, with the Latin American equivalents.
// Definitions are deliberately general (no invented figures); the legal wording lives in the explanations.

export type GlossCat = "vía" | "vehículo" | "señal" | "norma" | "documento" | "persona" | "otros";

export interface GlossEntry {
  id: string;
  /** Spain form, as used in the text. */
  term: string;
  /** Every spelling that should match (always includes the term). */
  forms: string[];
  cat: GlossCat;
  /** Plain-Spanish definition. */
  es: string;
  /** Common Latin American equivalents. */
  latam?: string;
  /** English gloss. */
  en: string;
}

const g = (id: string, term: string, cat: GlossCat, en: string, es: string, latam?: string, forms = ""): GlossEntry => ({
  id, term, cat, en, es, latam, forms: [term, ...forms.split("|").filter(Boolean)],
});

export const GLOSSARY: GlossEntry[] = [
  // Vía
  g("arcen", "arcén", "vía", "hard shoulder", "Franja de la carretera junto a la calzada, fuera de donde circulan los vehículos. Se usa para casos de emergencia.", "berma, hombrillo, banquina, acotamiento", "arcenes"),
  g("calzada", "calzada", "vía", "carriageway, roadway", "Parte de la carretera por donde circulan los vehículos, sin contar el arcén ni la acera.", "pista, vía, carretera", "calzadas"),
  g("carril", "carril", "vía", "lane", "Cada una de las franjas en que se divide la calzada, por donde cabe una fila de vehículos.", "carril, canal (en algunos países)", "carriles"),
  g("mediana", "mediana", "vía", "central reservation, median", "Zona que separa las dos calzadas de una autopista o autovía, para que los sentidos no se mezclen.", "separador central, camellón, parterre", "medianas"),
  g("isleta", "isleta", "vía", "traffic island", "Zona elevada o pintada en un cruce que ordena el tráfico y protege a los peatones.", "isla, refugio peatonal, glorieta pequeña", "isletas"),
  g("paso-peatones", "paso de peatones", "vía", "pedestrian crossing", "Lugar marcado en la calzada, normalmente con rayas blancas, por donde los peatones cruzan con prioridad.", "paso cebra, cruce peatonal, crucero peatonal", "pasos de peatones|paso para peatones|pasos para peatones|paso de cebra|pasos de cebra|cebra"),
  g("glorieta", "glorieta", "vía", "roundabout", "Cruce de forma circular en el que se circula alrededor de una isleta central.", "rotonda, redoma, rotatoria", "glorietas"),
  g("interseccion", "intersección", "vía", "junction, intersection", "Lugar donde se cruzan o se unen dos o más vías.", "cruce, esquina, crucero", "intersecciones|cruce|cruces"),
  g("cambio-sentido", "cambio de sentido", "vía", "U-turn", "Maniobra para volver por donde venías, en dirección contraria.", "retorno, vuelta en U, giro en U", "cambios de sentido"),
  g("interurbana", "vía interurbana", "vía", "rural road, road outside towns", "Carretera que va entre poblaciones, fuera de la zona de casas.", "carretera, ruta, vía rural", "vías interurbanas|interurbana|interurbanas"),
  g("travesia", "travesía", "vía", "road through a town", "Tramo de carretera que atraviesa un pueblo, con casas a los lados.", "tramo urbano de la carretera, ruta que cruza el pueblo", "travesías"),
  g("autovia", "autovía", "vía", "dual carriageway", "Carretera con dos calzadas separadas y accesos limitados, sin cruces al mismo nivel. Suele ser gratuita.", "autopista (sin peaje), vía rápida, carretera doble calzada", "autovías"),
  g("autopista", "autopista", "vía", "motorway, freeway", "Vía de calzadas separadas, con accesos limitados y sin cruces al mismo nivel. Muchas son de peaje.", "autopista, troncal, carretera de cuota (México)", "autopistas"),
  g("via-servicio", "vía de servicio", "vía", "service road", "Vía paralela a otra más importante que da acceso a las casas y negocios de al lado.", "calle lateral, lateral, carretera de servicio", "vías de servicio"),
  g("carril-bus", "carril bus", "vía", "bus lane", "Carril reservado a los autobuses y a los vehículos que la señal autorice.", "carril exclusivo, carril solo bus", "carril reservado|carriles reservados|carriles bus"),
  g("carril-bici", "carril bici", "vía", "cycle lane", "Carril reservado para bicicletas.", "ciclovía, ciclorruta, bicisenda", "carriles bici"),
  g("poblado", "poblado", "vía", "built-up area", "Zona con casas o edificios, cuya entrada y salida se marcan con señales.", "zona urbana, casco urbano, pueblo", "poblados"),
  g("via-urbana", "vía urbana", "vía", "urban road", "Calle o vía situada dentro de un poblado.", "calle, vía de la ciudad", "vías urbanas|urbana|urbanas"),
  g("convencional", "carretera convencional", "vía", "ordinary road", "Carretera normal de una sola calzada para los dos sentidos, que no es autopista ni autovía.", "carretera nacional, ruta de doble sentido", "carreteras convencionales|vía convencional|vías convencionales|convencional|convencionales"),
  g("via-automoviles", "vía para automóviles", "vía", "road for motor vehicles only", "Carretera con acceso limitado a la que no pueden entrar peatones ni vehículos lentos.", undefined, "vías para automóviles"),
  g("zona-peatonal", "zona peatonal", "vía", "pedestrian zone", "Calle o zona pensada para ir a pie, a la que los vehículos solo entran si se les autoriza.", "peatonal, calle peatonal, bulevar", "zonas peatonales|calle peatonal|calles peatonales"),
  g("acera", "acera", "vía", "pavement, sidewalk", "Parte elevada junto a la calzada, reservada a los peatones.", "andén, vereda, banqueta, caminería", "aceras"),
  g("bordillo", "bordillo", "vía", "kerb", "Borde de piedra que separa la acera de la calzada.", "cordón, sardinel, guardacantón", "bordillos"),
  g("cuneta", "cuneta", "vía", "ditch", "Zanja junto a la carretera que recoge el agua de lluvia.", "zanja, canal lateral", "cunetas"),
  g("apartadero", "apartadero", "vía", "lay-by, passing place", "Zona ancha junto a la carretera donde apartarte para dejar pasar a otros o parar.", "bahía, zona de descanso", "apartaderos"),
  g("area-descanso", "área de descanso", "vía", "rest area", "Lugar junto a la carretera para parar y descansar.", "zona de descanso, parador", "áreas de descanso|área de servicio|áreas de servicio"),
  g("vado", "vado", "vía", "dropped kerb for a driveway", "Entrada rebajada en la acera para que pasen vehículos a un garaje. Delante no se puede estacionar.", "entrada de garaje, rampa, cochera", "vados"),
  g("paso-nivel", "paso a nivel", "vía", "level crossing", "Cruce de la carretera con las vías del tren, sin puente ni túnel.", "cruce ferroviario, cruce de vía férrea", "pasos a nivel"),
  g("reductor", "reductor de velocidad", "vía", "speed bump", "Elevación en la calzada que obliga a ir despacio.", "tope, policía acostado, lomo de toro, rompemuelles, resalto", "reductores de velocidad|resalto|resaltos"),
  g("peaje", "peaje", "vía", "toll", "Pago por usar una autopista u otra vía.", "peaje, caseta de cobro, cuota", "peajes"),
  g("gasolinera", "gasolinera", "vía", "petrol station", "Lugar donde se pone combustible al vehículo.", "bomba de gasolina, estación de servicio, grifo, bencinera", "gasolineras"),
  g("zbe", "zona de bajas emisiones", "vía", "low-emission zone", "Zona de una ciudad en la que se limita la entrada de los vehículos que más contaminan.", undefined, "zonas de bajas emisiones|zbe"),

  // Vehículo
  g("turismo", "turismo", "vehículo", "passenger car", "Automóvil pensado para llevar personas, con hasta nueve plazas contando al conductor.", "carro, auto, automóvil", "turismos"),
  g("coche", "coche", "vehículo", "car", "Vehículo de cuatro ruedas con motor para llevar personas.", "carro, auto, automóvil", "coches"),
  g("ciclomotor", "ciclomotor", "vehículo", "moped", "Vehículo de dos o tres ruedas, con motor pequeño y poca velocidad.", "motoneta, moto pequeña, mobylette", "ciclomotores"),
  g("motocicleta", "moto", "vehículo", "motorcycle", "Vehículo de dos ruedas con motor, más potente que un ciclomotor.", "moto, motocicleta", "motos|motocicleta|motocicletas"),
  g("bici", "bicicleta", "vehículo", "bicycle", "Vehículo de dos ruedas que se mueve con los pedales.", "cicla, bici", "bicicletas|bici|bicis"),
  g("vmp", "vehículo de movilidad personal", "vehículo", "personal mobility vehicle (e-scooter)", "Vehículo eléctrico de una plaza, como el patinete eléctrico, con velocidad limitada.", "monopatín eléctrico, scooter eléctrico", "vehículos de movilidad personal|vmp|patinete eléctrico|patinete|patinetes"),
  g("quad", "quad", "vehículo", "quad bike", "Vehículo de cuatro ruedas con manillar, como una moto.", "cuatrimoto", "quads"),
  g("remolque", "remolque", "vehículo", "trailer", "Vehículo sin motor propio que se engancha a otro para arrastrarlo.", "tráiler, acoplado, carreta", "remolques"),
  g("furgoneta", "furgoneta", "vehículo", "van", "Vehículo cerrado, más alto que un coche, para llevar carga o personas.", "camioneta, van, furgón", "furgonetas"),
  g("todoterreno", "todoterreno", "vehículo", "off-road vehicle, SUV", "Vehículo alto y robusto, pensado para caminos difíciles.", "campero, camioneta 4x4, jeep", "todoterrenos"),
  g("monovolumen", "monovolumen", "vehículo", "people carrier, minivan", "Coche alto con mucho espacio interior para llevar varias personas.", "minivan, van familiar", "monovolúmenes"),
  g("autobus", "autobús", "vehículo", "bus", "Vehículo grande para transportar muchos pasajeros.", "bus, buseta, colectivo, micro, guagua, camión (México)", "autobuses"),
  g("tranvia", "tranvía", "vehículo", "tram", "Tren eléctrico ligero que circula por raíles dentro de la ciudad.", "tren ligero, metro ligero", "tranvías"),
  g("prioritario", "vehículo prioritario", "vehículo", "emergency vehicle", "Vehículo urgente, como una ambulancia, bomberos o policía, que lleva luces y sirena y al que hay que dejar paso.", "vehículo de emergencia", "vehículos prioritarios"),
  g("mma", "masa máxima autorizada", "vehículo", "maximum authorised mass", "Peso máximo que puede tener el vehículo con su carga, según su ficha técnica.", "peso bruto vehicular, peso máximo", "mma"),
  g("neumatico", "neumático", "vehículo", "tyre", "Rueda de goma rellena de aire que toca el suelo. De su estado depende el agarre.", "llanta, caucho, goma", "neumáticos"),
  g("dibujo", "dibujo de la banda de rodadura", "vehículo", "tyre tread", "Ranuras de la goma del neumático que expulsan el agua y dan agarre. Con el uso se gastan.", "labrado, cocada, banda de rodamiento, huella", "banda de rodadura|dibujo del neumático|dibujo|rodadura"),
  g("rueda-repuesto", "rueda de repuesto", "vehículo", "spare wheel", "Rueda de recambio para sustituir una pinchada.", "llanta de repuesto, llanta de emergencia, caucho de repuesto", "ruedas de repuesto|neumático de repuesto|rueda de emergencia"),
  g("cadenas", "cadenas de nieve", "vehículo", "snow chains", "Cadenas que se colocan en las ruedas para tener agarre en la nieve o el hielo.", "cadenas para llantas", "cadenas|cadena"),
  g("abs", "ABS", "vehículo", "anti-lock brakes", "Sistema que evita que las ruedas se bloqueen al frenar fuerte, para poder seguir girando el volante.", "frenos antibloqueo", "sistema antibloqueo|antibloqueo"),
  g("esp", "ESP", "vehículo", "electronic stability control", "Sistema que ayuda a que el coche no derrape, frenando cada rueda cuando hace falta.", "control de estabilidad, control electrónico de estabilidad (ESC)", "control de estabilidad"),
  g("sri", "sistema de retención infantil", "vehículo", "child seat", "Asiento especial homologado para que los niños viajen seguros, según su estatura y peso.", "silla para bebé, asiento de seguridad para niños", "sistemas de retención infantil|sri|silla infantil|sillas infantiles|sillita|sillitas|silla de niño|silla para niños"),
  g("reposacabezas", "reposacabezas", "vehículo", "head restraint", "Parte alta del asiento que sostiene la cabeza y evita lesiones en el cuello en un golpe.", "apoyacabezas, cabecera, cabezal", "reposacabezas|apoyacabezas"),
  g("cinturon", "cinturón de seguridad", "vehículo", "seat belt", "Correa que sujeta a los ocupantes al asiento en un frenazo o choque.", undefined, "cinturones de seguridad|cinturón|cinturones"),
  g("airbag", "airbag", "vehículo", "airbag", "Bolsa que se infla en un choque para amortiguar el golpe.", "bolsa de aire", "airbags"),
  g("casco", "casco", "vehículo", "helmet", "Protección para la cabeza, obligatoria en moto y ciclomotor.", undefined, "cascos"),
  g("volante", "volante", "vehículo", "steering wheel", "Aro que se gira con las manos para dirigir el vehículo.", "timón, dirección", "volantes"),
  g("maletero", "maletero", "vehículo", "boot, trunk", "Espacio para llevar equipaje, normalmente en la parte de atrás del coche.", "baúl, cajuela, maletera, portaequipajes", "maleteros"),
  g("capo", "capó", "vehículo", "bonnet, hood", "Tapa que cubre el motor.", "cofre, capó, bonete", "capós"),
  g("salpicadero", "salpicadero", "vehículo", "dashboard", "Panel delante del conductor con los relojes y los mandos.", "tablero, panel de instrumentos, torpedo", "salpicaderos"),
  g("testigo", "testigo luminoso", "vehículo", "warning light", "Luz del salpicadero que avisa de un fallo o de que algo está activado.", "luz de advertencia del tablero, luz indicadora", "testigos luminosos|testigos|testigo"),
  g("claxon", "claxon", "vehículo", "horn", "Aparato que hace ruido para avisar a otros.", "pito, bocina, corneta", "claxón|bocina"),
  g("intermitente", "intermitente", "vehículo", "indicator", "Luz que parpadea para avisar de que vas a girar o cambiar de carril.", "direccional, luz de giro, señal de giro", "intermitentes"),
  g("retrovisor", "retrovisor", "vehículo", "rear-view mirror", "Espejo para ver lo que hay detrás y a los lados del vehículo.", undefined, "retrovisores|espejo retrovisor|espejos retrovisores"),
  g("freno-mano", "freno de mano", "vehículo", "handbrake", "Freno que mantiene el vehículo parado cuando lo dejas estacionado.", "freno de emergencia, freno de parqueo, freno de estacionamiento", "frenos de mano|freno de estacionamiento"),
  g("embrague", "embrague", "vehículo", "clutch", "Pedal que desconecta el motor de las ruedas para cambiar de marcha.", "clutch, croche", "embragues"),
  g("caja-cambios", "caja de cambios", "vehículo", "gearbox", "Mecanismo que cambia la fuerza del motor según la marcha elegida.", "transmisión, caja de velocidades", "cajas de cambios"),
  g("marcha", "marcha", "vehículo", "gear", "Cada posición de la caja de cambios (primera, segunda...). También significa que el vehículo está moviéndose.", "cambio, velocidad", "marchas"),
  g("marcha-atras", "marcha atrás", "vehículo", "reverse", "Marcha que hace retroceder el vehículo.", "reversa", "marcha atras"),
  g("punto-muerto", "punto muerto", "vehículo", "neutral", "Posición de la palanca en la que el motor no mueve las ruedas.", "neutro, neutral", "puntos muertos"),
  g("gasoleo", "gasóleo", "vehículo", "diesel fuel", "Combustible de los motores diésel.", "diésel, ACPM (Colombia), gasoil", "gasoil|diésel|diesel"),
  g("etiqueta-ambiental", "etiqueta ambiental", "vehículo", "environmental label", "Pegatina de la DGT que clasifica el vehículo según lo que contamina.", "calcomanía de emisiones, holograma (México)", "etiquetas ambientales|distintivo ambiental|distintivos ambientales"),
  g("hibrido", "híbrido enchufable", "vehículo", "plug-in hybrid", "Vehículo con motor de combustión y motor eléctrico, que se puede cargar enchufándolo.", "híbrido plug-in", "híbridos enchufables|híbrido|híbridos"),
  g("repostar", "repostar", "vehículo", "to refuel", "Llenar el depósito de combustible.", "tanquear, cargar gasolina, llenar el tanque", "reposta|repostas|repostaje"),
  g("grua", "grúa", "vehículo", "tow truck", "Vehículo que se lleva los coches mal estacionados o averiados.", "grúa, remolcador", "grúas"),

  // Señal
  g("ceda", "ceda el paso", "señal", "give way", "Obligación de dejar pasar a quien tiene preferencia, frenando o parando si hace falta.", "ceda el paso, dar la vía, ceder el derecho de vía", "ceder el paso|cede el paso|ceder|cedes|cede|cederle|ceda"),
  g("stop", "stop", "señal", "stop sign", "Señal roja de ocho lados: obliga a parar del todo y ceder el paso antes de seguir.", "pare", "stops"),
  g("sen-obligacion", "señal de obligación", "señal", "mandatory sign", "Señal redonda y azul que te obliga a hacer algo.", "señal reglamentaria de obligación", "señales de obligación"),
  g("sen-prohibicion", "señal de prohibición", "señal", "prohibitory sign", "Señal redonda con borde rojo que te prohíbe algo.", "señal reglamentaria de prohibición", "señales de prohibición"),
  g("sen-peligro", "señal de peligro", "señal", "warning sign", "Señal triangular con borde rojo que avisa de un peligro más adelante.", "señal preventiva", "señales de peligro|señal de advertencia de peligro|señales de advertencia de peligro"),
  g("sen-indicacion", "señal de indicación", "señal", "information sign", "Señal cuadrada o rectangular, normalmente azul, que informa o aconseja.", "señal informativa", "señales de indicación"),
  g("sen-vertical", "señal vertical", "señal", "road sign (upright)", "Señal en un poste o panel, a diferencia de las marcas pintadas en el suelo.", "señal de tránsito", "señales verticales"),
  g("panel-complementario", "panel complementario", "señal", "supplementary plate", "Placa bajo una señal que añade datos, como distancia, horario o excepciones.", "tablero complementario, placa complementaria", "paneles complementarios|placa complementaria"),
  g("marcas-viales", "marcas viales", "señal", "road markings", "Rayas, flechas y dibujos pintados en el suelo de la vía.", "señalización horizontal, demarcación", "marca vial|marcas"),
  g("linea-continua", "línea continua", "señal", "solid line", "Raya sin cortes que no debes pisar ni cruzar.", "línea sólida, raya continua", "líneas continuas|raya continua|rayas continuas"),
  g("linea-discontinua", "línea discontinua", "señal", "dashed line", "Raya hecha de trazos que se puede cruzar con precaución.", "línea segmentada, línea cortada, raya punteada", "líneas discontinuas|raya discontinua|rayas discontinuas"),
  g("cebreado", "zona cebreada", "señal", "hatched area", "Zona pintada con rayas en la que no se debe entrar ni estacionar.", "zona rayada, marcas rayadas", "zonas cebreadas|cebreado|cebreados"),
  g("marca-acustica", "marca vial acústica", "señal", "rumble strip", "Rayas rugosas en el borde que hacen ruido y vibran si las pisas, para avisarte.", undefined, "marcas viales acústicas|marcas acústicas|bandas acústicas|banda acústica"),
  g("luces-emergencia", "luces de emergencia", "señal", "hazard lights", "Todos los intermitentes encendidos a la vez para avisar de un peligro o de un vehículo parado.", "luces de parqueo, luces estacionarias, balizas (Argentina)", "warning|warnings|luces de avería|luz de emergencia"),
  g("luces-cruce", "luces de cruce", "señal", "dipped headlights", "Luces para ver y ser visto sin deslumbrar a los demás.", "luces bajas, luces cortas", "luz de cruce|luces cortas|luz corta"),
  g("luces-carretera", "luces de carretera", "señal", "main-beam headlights", "Luces que alumbran muy lejos. Deslumbran, así que solo se usan si no hay nadie delante.", "luces altas, luces largas, luces brillantes", "luz de carretera|luces largas|luz larga"),
  g("luces-posicion", "luces de posición", "señal", "sidelights", "Luces pequeñas que indican que el vehículo está ahí. No sirven para ver bien.", "luces de estacionamiento, luces pequeñas", "luz de posición|luces de situación"),
  g("luces-antiniebla", "luces antiniebla", "señal", "fog lights", "Luces para ver mejor con niebla, lluvia o nieve muy intensas.", "faros antiniebla, neblineros, luces de niebla", "luz antiniebla|antiniebla|antinieblas|luces antinieblas"),
  g("v16", "baliza V-16", "señal", "V-16 emergency beacon", "Luz de emergencia ámbar que se pone sobre el techo del vehículo parado para avisar a los demás.", "baliza luminosa, luz de emergencia", "v-16|v16|balizas v-16|baliza|balizas"),
  g("triangulo", "triángulo de emergencia", "señal", "warning triangle", "Triángulo reflectante que se deja en el suelo para avisar de un vehículo parado.", "triángulo de seguridad, triángulo reflectante", "triángulos de emergencia|triángulo|triángulos"),
  g("chaleco", "chaleco reflectante", "señal", "high-visibility vest", "Prenda de colores muy visibles que debes ponerte antes de bajar a la carretera.", "chaleco reflectivo, chaleco de seguridad", "chalecos reflectantes|chaleco|chalecos"),

  // Norma
  g("conducir", "conducir", "norma", "to drive", "Llevar un vehículo, dirigiéndolo y controlándolo.", "manejar, guiar", "conduces|conduce|conducimos|conduzca|conduciendo|conducido|conducción"),
  g("circular", "circular", "norma", "to travel on the road", "Moverse un vehículo por la vía.", "transitar, rodar, andar", "circulas|circula|circulan|circulando|circulación|circulen"),
  g("aparcar", "aparcar", "norma", "to park", "Dejar el vehículo parado en un sitio. En las normas se dice \"estacionar\".", "parquear, estacionar, parqueo", "aparcas|aparca|aparcamiento|aparcado|aparcamientos"),
  g("estacionamiento", "estacionamiento", "norma", "parking (legal sense)", "Dejar el vehículo inmovilizado más de dos minutos, o sin que el conductor esté a su lado. No es lo mismo que parada o detención.", "parqueo, parqueadero", "estacionamientos|estacionar|estaciona|estacionas|estacionado|estacionados|estacionada"),
  g("parada", "parada", "norma", "stop (legal sense)", "Dejar el vehículo inmovilizado menos de dos minutos, con el conductor dentro o cerca, por ejemplo para subir o bajar personas.", undefined, "paradas"),
  g("detencion", "detención", "norma", "halt (legal sense)", "Parar el vehículo un momento por necesidades del tráfico, como un semáforo o un atasco, o por orden de un agente.", "parada breve, detención", "detenciones|detenerse|detenerte"),
  g("adelantar", "adelantar", "norma", "to overtake", "Pasar a un vehículo que va delante por tu mismo sentido, saliendo de tu fila.", "pasar, sobrepasar, rebasar", "adelanta|adelantas|adelantan|adelanten|adelantado|adelantando|adelantamos|adelantamiento|adelantamientos|adelantes"),
  g("rebasar", "rebasar", "norma", "to exceed, to pass", "Pasar de un punto o de un límite. Con vehículos es adelantar; con la velocidad, superarla.", "rebasar (adelantar en México)", "rebasa|rebasas|rebasan|rebase"),
  g("prioridad", "prioridad", "norma", "priority, right of way", "Derecho de pasar antes que otros en un cruce o en una maniobra.", "derecho de vía, preferencia", "prioridades|preferencia"),
  g("velocidad-generica", "velocidad genérica", "norma", "default speed limit", "Límite de velocidad que vale en cada tipo de vía cuando ninguna señal dice otra cosa.", "límite de velocidad general", "velocidades genéricas|límites genéricos|genérica|genéricas"),
  g("circulacion-trafico", "tráfico", "norma", "traffic", "Circulación de vehículos y personas por las vías.", "tránsito (en muchos países \"tráfico\" es el atasco)", "tráfico"),
  g("atasco", "atasco", "norma", "traffic jam", "Mucho tráfico en el que los vehículos casi no avanzan.", "trancón, embotellamiento, taco, tapón, cola", "atascos|retención|retenciones"),
  g("maniobra", "maniobra", "norma", "manoeuvre", "Cualquier movimiento del vehículo, como girar, adelantar, parar o retroceder.", undefined, "maniobras"),
  g("incorporarse", "incorporarse", "norma", "to merge", "Entrar en una vía o carril desde otro sitio.", "integrarse, entrar a la vía", "incorporas|incorporarte|incorporar|incorporación|incorpora"),
  g("senalizar", "señalizar", "norma", "to signal", "Avisar de lo que vas a hacer con los intermitentes o con el brazo, o poner señales en un sitio.", "indicar, avisar, señalar", "señalizas|señalizando|señalizado|señalizados|señalizo|señalizarlo|señalización"),
  g("inmovilizar", "inmovilizado", "norma", "stopped, immobilised", "Que se ha quedado parado y no puede moverse, por ejemplo por una avería.", "varado, detenido", "inmovilizada|inmovilizar|inmovilizas|inmovilización"),
  g("averia", "avería", "norma", "breakdown", "Fallo del vehículo que impide circular o hace peligroso hacerlo.", "falla mecánica, daño, varada", "averías"),
  g("remolcar", "remolcar", "norma", "to tow", "Arrastrar un vehículo averiado con otro.", "jalar, arrastrar, remolcar", "remolca|remolcado|remolcado"),
  g("tasa-alcoholemia", "tasa de alcoholemia", "norma", "blood alcohol limit", "Cantidad de alcohol en sangre o en el aire que sacas de los pulmones. Hay máximos permitidos para conducir.", "nivel de alcohol, grado de alcohol en sangre", "tasas de alcoholemia|alcoholemia"),
  g("mg-l", "mg/l", "norma", "milligrams per litre", "Miligramos por litro. Es la unidad con la que se mide el alcohol en el aire espirado.", undefined, ""),
  g("g-l", "g/l", "norma", "grams per litre", "Gramos por litro. Es la unidad con la que se mide el alcohol en la sangre.", undefined, ""),
  g("aire-espirado", "aire espirado", "norma", "exhaled air", "El aire que sacas de los pulmones al soplar. Se mide para saber cuánto alcohol llevas.", undefined, ""),
  g("prueba-alcohol", "prueba de alcoholemia", "norma", "breath test", "Prueba en la que soplas en un aparato para medir el alcohol que llevas.", "alcoholímetro, prueba de alcoholimetría", "pruebas de alcoholemia|etilómetro|alcoholímetro|alcotest|prueba de alcohol"),
  g("distancia-seguridad", "distancia de seguridad", "norma", "safe following distance", "Espacio libre que dejas con el vehículo de delante para poder frenar a tiempo.", "distancia de seguimiento, distancia prudente", "distancias de seguridad"),
  g("distancia-reaccion", "distancia de reacción", "norma", "reaction distance", "Lo que recorres desde que ves el peligro hasta que empiezas a frenar.", undefined, "distancias de reacción"),
  g("distancia-frenado", "distancia de frenado", "norma", "braking distance", "Lo que recorres desde que pisas el freno hasta que el vehículo se para.", undefined, "distancias de frenado"),
  g("distancia-detencion", "distancia de detención", "norma", "stopping distance", "Suma de la distancia de reacción y la de frenado: todo lo que recorres hasta parar.", undefined, "distancias de detención"),
  g("aquaplaning", "aquaplaning", "norma", "aquaplaning", "Pérdida de agarre cuando una capa de agua separa los neumáticos del asfalto.", "hidroplaneo, acuaplaneo", "hidroplaneo"),
  g("derrape", "derrape", "norma", "skid", "Deslizamiento del vehículo cuando las ruedas pierden agarre.", "patinar, deslizarse", "derrapes|derrapar|derrapan"),
  g("rasante", "cambio de rasante", "norma", "brow of a hill, dip", "Subida o bajada del terreno que no te deja ver lo que hay más allá.", "cresta, cima, subida o bajada", "cambios de rasante|rasante|rasantes"),
  g("angulo-muerto", "ángulo muerto", "norma", "blind spot", "Zona alrededor del vehículo que no se ve en los espejos.", "punto ciego", "ángulos muertos"),
  g("deslumbrar", "deslumbrar", "norma", "to dazzle", "Cegar un momento a alguien con una luz fuerte.", "encandilar, ofuscar", "deslumbra|deslumbran|deslumbrando|deslumbramiento|deslumbre"),
  g("microsueno", "microsueño", "norma", "micro-sleep", "Cabezada de unos segundos en la que te duermes sin darte cuenta, muy peligrosa al volante.", undefined, "microsueños"),
  g("homologado", "homologado", "norma", "approved, type-certified", "Aprobado oficialmente porque cumple las normas de seguridad.", "certificado, aprobado", "homologada|homologados|homologadas"),
  g("rgc", "Reglamento General de Circulación", "norma", "General Traffic Regulations", "Norma española que recoge las reglas de circulación que se preguntan en el examen.", "código de tránsito", "rgc"),
  g("novel", "conductor novel", "norma", "novice driver", "Conductor con poco tiempo de permiso, al que se le exigen normas más estrictas, por ejemplo menos alcohol.", "conductor principiante, conductor nuevo", "conductores noveles|novel|noveles"),
  g("infraccion", "infracción", "norma", "offence", "Hacer algo que las normas prohíben.", "contravención, falta, comparendo", "infracciones"),
  g("sancion", "sanción", "norma", "penalty", "Castigo por una infracción: una multa y, a veces, la pérdida de puntos.", "multa, castigo, infracción", "sanciones|sancionar|sanciona|sancionado"),
  g("multa", "multa", "norma", "fine", "Sanción en dinero por saltarse una norma.", "comparendo, boleta, parte, infracción", "multas"),
  g("delito", "delito", "norma", "criminal offence", "Falta muy grave que juzga un tribunal, no solo una multa. Por ejemplo, conducir con mucho alcohol.", undefined, "delitos"),
  g("autoescuela", "autoescuela", "norma", "driving school", "Escuela donde se aprende a conducir y se prepara el examen.", "escuela de conducción, academia de manejo", "autoescuelas"),

  // Documento
  g("permiso", "permiso de conducción", "documento", "driving licence", "Documento que te autoriza a conducir. También se le llama carné.", "licencia de conducción, licencia, pase, brevete", "permiso de conducir|permisos de conducción|carné de conducir|carnet de conducir|carné|carnet|permiso|permisos"),
  g("permiso-b", "permiso B", "documento", "category B licence", "Permiso que sirve para conducir turismos y furgonetas ligeras.", "licencia de automóvil particular", "carné B|carnet B|permiso de la clase B"),
  g("itv", "ITV", "documento", "MOT, roadworthiness test", "Revisión obligatoria cada cierto tiempo que comprueba que el vehículo es seguro y no contamina de más.", "revisión técnico-mecánica, revisión técnica, verificación vehicular", "inspección técnica de vehículos|inspección técnica|itv"),
  g("puntos", "carné por puntos", "documento", "points licence", "Sistema en el que tu permiso tiene un saldo de puntos que pierdes con ciertas infracciones.", "puntos de la licencia", "permiso por puntos|puntos del carné|puntos del permiso|saldo de puntos|puntos"),
  g("permiso-circulacion", "permiso de circulación", "documento", "vehicle registration document", "Documento del vehículo (no del conductor) que dice quién es el dueño y que está matriculado.", "tarjeta de propiedad, licencia de tránsito, tarjeta de circulación", "permisos de circulación"),
  g("ficha-tecnica", "ficha técnica", "documento", "vehicle data sheet", "Documento con las características del vehículo y sus revisiones.", "tarjeta de propiedad, ficha técnica", "tarjeta ITV|fichas técnicas"),
  g("seguro", "seguro obligatorio", "documento", "compulsory insurance", "Seguro que todo vehículo debe tener para cubrir los daños que cause a otros.", "SOAT, seguro obligatorio, póliza", "seguro de responsabilidad civil|seguro del vehículo"),
  g("matricula", "matrícula", "documento", "number plate", "Letras y números de la placa que identifican al vehículo.", "placa, patente, chapa", "matrículas"),
  g("curso", "curso de sensibilización", "documento", "road safety course", "Curso para recuperar puntos del permiso.", "curso de reeducación vial", "cursos de sensibilización|curso de reeducación|curso de reeducación vial"),

  // Persona / organismos
  g("dgt", "DGT", "persona", "Spanish traffic authority", "Dirección General de Tráfico: organismo del Estado que se encarga de las normas, los permisos y las señales de tráfico en España.", "similar a la secretaría de tránsito o movilidad", "dgt"),
  g("guardia-civil", "Guardia Civil", "persona", "Guardia Civil (police)", "Cuerpo de policía de España que vigila las carreteras y el campo, entre otras tareas.", "policía de carreteras, policía de tránsito", "guardia civil|guardias civiles"),
  g("agente", "agente de tráfico", "persona", "traffic officer", "Policía o guardia civil que regula la circulación. Sus órdenes mandan sobre semáforos y señales.", "agente de tránsito, oficial de tránsito", "agentes de tráfico|agente|agentes|agente de la autoridad|agentes de la autoridad"),
  g("conductor", "conductor", "persona", "driver", "Persona que lleva un vehículo.", "chofer, piloto, manejador", "conductores|conductora|conductoras"),
  g("peaton", "peatón", "persona", "pedestrian", "Persona que va a pie por la vía.", "transeúnte", "peatones"),
  g("copiloto", "copiloto", "persona", "front passenger", "Persona que viaja en el asiento delantero junto al conductor.", "pasajero delantero, copiloto", "acompañante|acompañantes|copilotos"),
];

// ---- matching ---------------------------------------------------------------------------

/** Lowercase and strip accents without changing the string length (so indexes line up). */
export function norm(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    out += /\s/.test(c) ? " " : (c.normalize("NFD").charAt(0).toLowerCase() || c);
  }
  return out;
}

export const BY_ID: Record<string, GlossEntry> = Object.fromEntries(GLOSSARY.map((e) => [e.id, e]));

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
let cache: { re: RegExp; map: Map<string, GlossEntry> } | null = null;
function index() {
  if (cache) return cache;
  const map = new Map<string, GlossEntry>();
  for (const e of GLOSSARY) for (const f of e.forms) { const k = norm(f); if (!map.has(k)) map.set(k, e); }
  const keys = [...map.keys()].sort((a, b) => b.length - a.length);
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${keys.map(escapeRe).join("|")})(?![\\p{L}\\p{N}])`, "gu");
  cache = { re, map };
  return cache;
}

export type Piece = string | { text: string; entry: GlossEntry };

/** Split a text into plain strings and glossary hits. Whole words, longest first, each entry once per call. */
export function glossify(text: string): Piece[] {
  const { re, map } = index();
  const n = norm(text);
  const seen = new Set<string>();
  const out: Piece[] = [];
  let last = 0;
  re.lastIndex = 0;
  for (let m = re.exec(n); m; m = re.exec(n)) {
    const start = m.index + m[1].length;
    const end = start + m[2].length;
    const entry = map.get(m[2]);
    if (!entry || seen.has(entry.id)) continue;
    seen.add(entry.id);
    if (start > last) out.push(text.slice(last, start));
    out.push({ text: text.slice(start, end), entry });
    last = end;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Search: matches term, forms, Latin American words, Spanish definition and English gloss. Best first. */
export function searchGlossary(q: string, list: GlossEntry[] = GLOSSARY): GlossEntry[] {
  const nq = norm(q).trim();
  if (!nq) return list;
  const scored: [number, GlossEntry][] = [];
  for (const e of list) {
    const has = (s: string) => norm(s).includes(nq);
    const starts = (s: string) => norm(s).startsWith(nq);
    const s = starts(e.term) ? 0 : e.forms.some(starts) ? 1 : has(e.term) || e.forms.some(has) ? 2
      : e.latam && has(e.latam) ? 3 : has(e.en) ? 4 : has(e.es) ? 5 : -1;
    if (s >= 0) scored.push([s, e]);
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1].term.localeCompare(b[1].term, "es")).map(([, e]) => e);
}

export const CAT_ORDER: GlossCat[] = ["vía", "vehículo", "señal", "norma", "documento", "persona", "otros"];
