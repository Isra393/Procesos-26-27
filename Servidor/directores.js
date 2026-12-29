import { normalizar } from "./interprete-descripcion.js";

// Una persona se acepta como director si TMDB la clasifica así o ha dirigido bastante.
const DIRIGIDAS_MINIMAS = 5;
const VOTOS_CONOCIDA = 100;
// Un apellido suelto es ambiguo: solo vale el de alguien con obra conocida.
const BUSQUEDAS_MAXIMAS = 4;

const comparable = nombre => normalizar(nombre).replace(/[^a-z0-9]+/g, " ").trim();

function coincide(persona, buscado) {
  if (!Number.isSafeInteger(persona?.id) || persona.id < 1 || typeof persona.name !== "string") return false;
  const nombre = comparable(persona.name);
  if (nombre === buscado) return true;
  return nombre.endsWith(` ${buscado}`) && persona.known_for_department === "Directing" &&
    Array.isArray(persona.known_for) && persona.known_for.some(obra => obra?.vote_count >= VOTOS_CONOCIDA);
}

// Busca en TMDB los posibles nombres. Lo que no sea un director reconocible se ignora.
export async function resolverDirectores(adaptador, personas, leerPelicula) {
  const directores = [];
  let busquedas = 0;

  async function buscar(texto) {
    busquedas += 1;
    const datos = await adaptador.consultar("/search/person",
      { query: texto, language: "es-ES", include_adult: false, page: 1 });
    const candidatas = Array.isArray(datos?.results) ? datos.results.filter(p => coincide(p, texto)) : [];
    const persona = candidatas.find(p => p.known_for_department === "Directing") ?? candidatas[0];
    if (!persona) return null;
    const creditos = await adaptador.consultar(`/person/${persona.id}/movie_credits`, { language: "es-ES" });
    const dirigidas = new Map();
    for (const obra of Array.isArray(creditos?.crew) ? creditos.crew : []) {
      const pelicula = obra?.job === "Director" ? leerPelicula(obra) : null;
      if (pelicula) dirigidas.set(pelicula.id, pelicula);
    }
    const peliculas = [...dirigidas.values()].sort((a, b) => b.votos - a.votos || a.id - b.id);
    const conocidas = peliculas.filter(p => p.votos >= VOTOS_CONOCIDA).length;
    if (!peliculas.length ||
        (persona.known_for_department !== "Directing" && conocidas < DIRIGIDAS_MINIMAS)) return null;
    return { id: persona.id, nombre: persona.name.trim(), peliculas };
  }

  for (const { texto, introducida } of personas) {
    const palabras = texto.split(" ");
    // «sorogoyen de amigos»: si el texto completo no es un nombre, se prueba el principio.
    const intentos = [palabras.length, 2, 1].filter((n, i, lista) =>
      n <= palabras.length && lista.indexOf(n) === i && (n > 1 || introducida));
    for (const n of intentos) {
      if (busquedas >= BUSQUEDAS_MAXIMAS) return directores;
      const director = await buscar(palabras.slice(0, n).join(" "));
      if (director) {
        if (!directores.some(({ id }) => id === director.id)) directores.push(director);
        break;
      }
    }
  }
  return directores;
}

const contar = valores => {
  const totales = new Map();
  valores.forEach(valor => totales.set(valor, (totales.get(valor) ?? 0) + 1));
  return [...totales].sort((a, b) => b[1] - a[1]).map(([valor]) => valor);
};

// «Estilo» son solo datos comprobables: sus géneros e idioma más frecuentes.
export function perfilDirector({ peliculas }) {
  const conocidas = peliculas.filter(p => p.votos >= 10);
  const base = conocidas.length ? conocidas : peliculas;
  return {
    generos: contar(base.flatMap(p => p.generos)).slice(0, 2),
    idioma: contar(base.map(p => p.idioma).filter(Boolean))[0] ?? null,
    destacadas: base.slice(0, 3)
  };
}
