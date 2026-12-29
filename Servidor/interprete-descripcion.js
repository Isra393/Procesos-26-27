// Convierte la descripción libre en criterios que TMDB puede comprobar.
// Es un diccionario cerrado y explicable: no hay IA ni se adivina lo que no aparece.

export const DESCRIPCION_MAXIMA = 300;

// Identificadores oficiales de géneros de película de TMDB.
export const GENEROS = Object.freeze({
  28: "acción", 12: "aventura", 16: "animación", 35: "comedia", 80: "crimen",
  99: "documental", 18: "drama", 10751: "familiar", 14: "fantasía", 36: "historia",
  27: "terror", 10402: "música", 9648: "misterio", 10749: "romance",
  878: "ciencia ficción", 53: "suspense", 10752: "bélica", 37: "western"
});

// Países de producción (ISO 3166-1) e idiomas originales (ISO 639-1) que se reconocen.
export const PAISES = Object.freeze({
  ES: "España", FR: "Francia", IT: "Italia", DE: "Alemania", GB: "Reino Unido", PT: "Portugal",
  US: "Estados Unidos", MX: "México", AR: "Argentina", CO: "Colombia", CL: "Chile", BR: "Brasil",
  JP: "Japón", KR: "Corea del Sur", CN: "China", IN: "India", DK: "Dinamarca", SE: "Suecia", NO: "Noruega"
});
export const IDIOMAS = Object.freeze({
  es: "español", en: "inglés", fr: "francés", it: "italiano", de: "alemán", pt: "portugués",
  ja: "japonés", ko: "coreano"
});

const RAICES_PAIS = [
  [/^espan(a|ol)/, "ES"], [/^(francia$|frances)/, "FR"], [/^(italia$|italian)/, "IT"],
  [/^(alemania$|aleman)/, "DE"], [/^(britanic|inglaterra$|ingles)/, "GB"], [/^portug/, "PT"],
  [/^(american|estadounidens|eeuu$|hollywood)/, "US"], [/^mexic/, "MX"], [/^argentin/, "AR"],
  [/^colombia/, "CO"], [/^chilen|^chile$/, "CL"], [/^brasil/, "BR"], [/^japon/, "JP"],
  [/^(corea$|corean)/, "KR"], [/^chin(a|as|o|os)$/, "CN"], [/^(india|bollywood)$/, "IN"],
  [/^(dinamarca$|danes)/, "DK"], [/^(suecia$|suec[oa])/, "SE"], [/^norueg/, "NO"]
];
// Solo detrás de «en»: «drama español» es un país; «drama en español», un idioma.
const PALABRAS_IDIOMA = {
  espanol: "es", castellano: "es", ingles: "en", frances: "fr", italiano: "it",
  aleman: "de", portugues: "pt", japones: "ja", coreano: "ko"
};

// Raíces sin tildes; coinciden con el principio de la palabra.
const RAICES = [
  [/^accion/, [28]], [/^(persecucion|explosion)/, [28]], [/^(superheroe|heroe)/, [28]],
  [/^aventur/, [12]], [/^(animacion|animad|dibujos)/, [16]],
  [/^(comedia|comic[ao]|divertid|divertirme|gracios|humor|reir|risa)/, [35]],
  [/^(crimen|criminal|policiac|mafia|gangster|atraco|ladron)/, [80]],
  [/^detective/, [80, 9648]], [/^documental/, [99]],
  [/^(drama|dramatic|emotiv|llorar|triste|conmovedor)/, [18]],
  [/^(familia|infantil|ninos)/, [10751]],
  [/^(fantasia|fantastic|magia|magic|dragon)/, [14]],
  [/^(historic|epoca$)/, [36]],
  [/^(terror|miedo|zombi|fantasma|vampiro)/, [27]],
  [/^(musica$|musical)/, [10402]], [/^(misterio|enigma)/, [9648]],
  [/^intriga/, [53, 9648]],
  [/^(romance|romantic|amor$)/, [10749]],
  [/^(scifi|futurist|espacio$|espacial|robot|alien|extraterrestre)/, [878]],
  [/^(suspense|thriller|tension)/, [53]],
  [/^(belic|guerra)/, [10752]], [/^(western|vaquero)/, [37]]
];

const NEGACION = new Set(["sin", "no", "ni", "nada", "evitar", "excepto", "salvo"]);
const FIN_NEGACION = new Set(["pero", "sino", "aunque", "si", "|"]);
const ALCANCE_NEGACION = 4;

export function normalizar(texto) {
  return texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()
    .replace(/estados unidos|ee\.? ?uu\.?/g, "eeuu").replace(/reino unido/g, "inglaterra")
    .replace(/ciencia[\s-]+ficcion|sci[\s-]?fi/g, "scifi");
}

function leerDuracion(texto) {
  const horas = { una: 1, dos: 2, tres: 3 };
  const limite = texto.match(
    /(?:menos de|maximo(?: de)?|como mucho|hasta) (\d{1,3}|una|dos|tres) ?(horas?|h\b|minutos?|min\b)( y media)?/
  );
  if (!limite) return null;
  const cantidad = horas[limite[1]] ?? Number(limite[1]);
  const minutos = limite[2].startsWith("h") ? cantidad * 60 + (limite[3] ? 30 : 0) : cantidad;
  return minutos >= 30 && minutos <= 400 ? minutos : null;
}

const DECADAS = { treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90 };

function leerPeriodo(texto, anioActual) {
  const decada = texto.match(/\b(?:anos|decada de(?: los)?|de los) (?:(?:19)?([2-9]0)|(20[0-2]0)|([a-z]+enta))\b(?! ?(?:min|h\b|hora))/);
  const desde = decada && (decada[2] ? Number(decada[2])
    : 1900 + (decada[1] ? Number(decada[1]) : DECADAS[decada[3]] ?? NaN));
  if (desde) {
    return { desde, hasta: desde + 9 };
  }
  if (/\b(clasic[ao]s?|antigu[ao]s?)\b/.test(texto)) return { desde: null, hasta: 1979 };
  if (/\b(recientes?|actual(es)?|modern[ao]s?|estreno)\b/.test(texto)) {
    return { desde: anioActual - 5, hasta: null };
  }
  return null;
}

// Palabras corrientes que nunca forman parte de un nombre propio en una petición.
const CORRIENTES = new Set(`a al algo alguna algun alguno algunas anos apetece apeteceria buena bueno buenas bueno buscando
  busco cine como con cual cuando dame decada de del dia director directora directores dirigida dirigidas dirigido dirigidos
  e el ella en encaje encajen encajar entretenida es esa ese esta este esten estilo estrellas estreno estrenos favorita
  favoritas film filme gran grandes gusta gustan gustaria ha haya hacer han hasta hecha hechas historia historias hora horas
  hoy interesante la largas las le lo los manana maximo mas me mejor mejores menos mi minutos mis mucho muy noche o obra
  obras otra otras para parecida parecidas parecido pase peli pelicula peliculas pelis pero poco por preferida puede pueda
  que quiero quisiera recomienda recomiendame salga salgan se sea sean ser si similar similares sobre son su sus suya suyas
  tarde tipo tiene tengan toda todas todo tu un una unas uno unos ver vea verlas viendo vista y yo`.split(/\s+/));
// Unen las partes de un apellido: «Guillermo del Toro», «Álex de la Iglesia».
const NEXOS = new Set(["de", "del", "la", "las", "los", "el"]);
const INTRODUCEN = new Set(["de", "del", "por", "director", "directora", "estilo"]);
const PERIODO = /^(clasic|antigu|recient|actual|modern|estren|cort[ao]|larg[ao]|[a-z]+enta$|treinta$)/;
const PALABRAS_NOMBRE_MAXIMAS = 5;

const reconocida = palabra => CORRIENTES.has(palabra) || PERIODO.test(palabra) || /\d/.test(palabra) ||
  Object.hasOwn(PALABRAS_IDIOMA, palabra) || RAICES.some(([raiz]) => raiz.test(palabra)) ||
  RAICES_PAIS.some(([raiz]) => raiz.test(palabra));

// Posibles nombres de director. Son candidatos: solo cuentan si TMDB los confirma.
function leerPersonas(palabras) {
  const personas = [];
  // Un apellido suelto vale si es lo único escrito: «sorogoyen».
  let actual = [], nexos = [], introducida = palabras.length === 1, negacion = 0;
  const cerrar = () => {
    if (actual.length && actual.length <= PALABRAS_NOMBRE_MAXIMAS && (introducida || actual.length > 1) &&
        actual.some(palabra => palabra.length > 2)) {
      const texto = actual.join(" ");
      if (!personas.some(persona => persona.texto === texto)) personas.push({ texto, introducida });
    }
    actual = [];
    nexos = [];
  };

  for (const palabra of palabras) {
    if (NEGACION.has(palabra)) { cerrar(); introducida = false; negacion = ALCANCE_NEGACION; continue; }
    if (FIN_NEGACION.has(palabra)) { cerrar(); introducida = false; negacion = 0; continue; }
    if (negacion > 0) { negacion -= 1; continue; }
    if (NEXOS.has(palabra)) {
      if (actual.length) nexos.push(palabra);
      else if (INTRODUCEN.has(palabra)) introducida = true;
      continue;
    }
    if (palabra === "y" || palabra === "o") { cerrar(); continue; }
    if (reconocida(palabra)) { cerrar(); introducida = INTRODUCEN.has(palabra); continue; }
    actual.push(...nexos, palabra);
    nexos = [];
  }
  cerrar();
  return personas;
}

export function interpretarDescripcion(descripcion, { anioActual = new Date().getFullYear() } = {}) {
  const texto = normalizar(descripcion);
  const palabras = texto.replace(/[.,;:!?¡¿()]/g, " | ").split(/[^a-z0-9|]+/).filter(Boolean);
  const deseados = new Set();
  const excluidos = new Set();
  const paises = new Set();
  const idiomas = new Set();
  let anterior = null;
  let duracionMaxima = leerDuracion(texto);
  let negacion = 0;

  for (const palabra of palabras) {
    const trasEn = anterior === "en";
    anterior = palabra;
    if (NEGACION.has(palabra)) {
      negacion = ALCANCE_NEGACION;
      continue;
    }
    if (FIN_NEGACION.has(palabra)) {
      negacion = 0;
      continue;
    }

    const negada = negacion > 0;
    if (negacion > 0) negacion -= 1;

    // «corta» y «no muy larga» significan lo mismo.
    if ((!negada && /^cort(a|as|ita)$/.test(palabra)) || (negada && /^larg(a|as)$/.test(palabra))) {
      duracionMaxima ??= 100;
    }

    // TMDB no permite excluir países ni idiomas: si se niegan, no se dan por entendidos.
    if (!negada) {
      if (trasEn && Object.hasOwn(PALABRAS_IDIOMA, palabra)) idiomas.add(PALABRAS_IDIOMA[palabra]);
      else for (const [raiz, pais] of RAICES_PAIS) if (raiz.test(palabra)) paises.add(pais);
    }

    for (const [raiz, generos] of RAICES) {
      if (raiz.test(palabra)) generos.forEach(id => (negada ? excluidos : deseados).add(id));
    }
  }

  // Ante una contradicción prevalece lo que el usuario no quiere ver.
  excluidos.forEach(id => deseados.delete(id));
  const periodo = leerPeriodo(texto, anioActual);

  return {
    generos: [...deseados],
    excluidos: [...excluidos],
    paises: [...paises],
    idiomas: [...idiomas],
    duracionMaxima,
    periodo,
    personas: leerPersonas(palabras),
    reconocida: deseados.size + excluidos.size + paises.size + idiomas.size > 0 || duracionMaxima !== null || periodo !== null
  };
}
