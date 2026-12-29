import { ID_PELICULA_MAXIMO } from "./detalle-pelicula.js";
import { DESCRIPCION_MAXIMA, GENEROS, IDIOMAS, PAISES, interpretarDescripcion } from "./interprete-descripcion.js";
import { perfilDirector, resolverDirectores } from "./directores.js";
import { TOTAL_RECIENTES } from "./peliculas-recientes.js";

export const TOTAL_RECOMENDACIONES = 3;
// Límite de consultas de disponibilidad por petición.
export const COMPROBACIONES_MAXIMAS = 12;
// Películas ya enseñadas que el cliente puede indicar para no repetirlas.
export const MOSTRADAS_MAXIMAS = 60;
const VOTOS_MINIMOS = 100;
// Al acotar país o idioma hay menos catálogo y menos votos por película.
const VOTOS_MINIMOS_ACOTADA = 30;
// La obra de un director pedido se muestra aunque sea poco conocida.
const VOTOS_MINIMOS_DIRECTOR = 10;
// De las tres, cuántas son del director; el resto se acerca a su estilo.
const PROPIAS_DIRECTOR = 2;
// Puntos de azar: alternan opciones parecidas sin colar una claramente peor.
const VARIACION = 10;
const NOTA_MEDIA = 6.5;
const PESOS = Object.freeze({ descripcion: 50, afinidad: 20, relacionada: 20, calidad: 10 });

const CARTEL_BASE = "https://image.tmdb.org/t/p/w500";
const CARTEL_SEGURO = /^\/[A-Za-z0-9][A-Za-z0-9._-]*$/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

const MENSAJES_ERROR = {
  DESCRIPCION_INVALIDA: `Describe qué te apetece ver con un máximo de ${DESCRIPCION_MAXIMA} caracteres.`,
  MOSTRADAS_INVALIDAS: "La lista de películas ya mostradas no es válida.",
  RECOMENDACION_RESPUESTA_INVALIDA: "El catálogo devolvió una respuesta no válida."
};

export const MENSAJES = Object.freeze({
  SIN_PLATAFORMAS: "Guarda al menos una plataforma en «Mis plataformas» para recibir recomendaciones.",
  SIN_RECIENTES: "Guarda tus tres últimas películas vistas para recibir recomendaciones.",
  DESCRIPCION_NO_RECONOCIDA:
    "No hemos reconocido ninguna preferencia. Prueba con un género, un director, un país, una época o una duración: «pelis de Almodóvar», «drama español», «comedia romántica de los años 90» o «suspense sin terror, menos de 2 horas».",
  SIN_COINCIDENCIAS:
    "No hemos encontrado películas incluidas en tus plataformas que encajen. Prueba con una descripción menos concreta.",
  DIRECTOR_SIN_DISPONIBLES:
    "No hemos encontrado películas de ese director incluidas en tus plataformas que encajen. Te proponemos otras cercanas a su estilo.",
  REPETIDAS: "No quedan tres películas nuevas que encajen, así que repetimos alguna ya mostrada.",
  POCAS_COINCIDENCIAS:
    "Hemos encontrado menos de tres películas incluidas en tus plataformas que encajen con lo que pides."
});

export class ErrorRecomendacion extends Error {
  constructor(codigo) {
    super(MENSAJES_ERROR[codigo]);
    this.name = "ErrorRecomendacion";
    this.codigo = codigo;
  }
}

export function validarPeticion(cuerpo) {
  const descripcion = cuerpo?.descripcion;
  if (!cuerpo || typeof cuerpo !== "object" ||
      Object.keys(cuerpo).some(clave => clave !== "descripcion" && clave !== "mostradas") ||
      typeof descripcion !== "string" || !descripcion.trim() ||
      descripcion.length > DESCRIPCION_MAXIMA ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/.test(descripcion)) {
    throw new ErrorRecomendacion("DESCRIPCION_INVALIDA");
  }
  const { mostradas = [] } = cuerpo;
  if (!Array.isArray(mostradas) || mostradas.length > MOSTRADAS_MAXIMAS ||
      mostradas.some(id => !Number.isSafeInteger(id) || id < 1 || id > ID_PELICULA_MAXIMO)) {
    throw new ErrorRecomendacion("MOSTRADAS_INVALIDAS");
  }
  return { descripcion: descripcion.trim(), mostradas };
}

function texto(valor) {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim();
  return limpio && !CONTROL.test(limpio) ? limpio : null;
}

// Devuelve null si falta un dato imprescindible: una película rara no anula el resto.
function normalizarCandidata(dato) {
  const titulo = texto(dato?.title) ?? texto(dato?.original_title);
  if (!titulo || !Number.isSafeInteger(dato.id) || dato.id < 1 || dato.id > ID_PELICULA_MAXIMO ||
      dato.adult === true || !Array.isArray(dato.genre_ids)) return null;
  const anio = typeof dato.release_date === "string"
    ? dato.release_date.match(/^(\d{4})-\d{2}-\d{2}$/)?.[1] : null;
  const cartel = typeof dato.poster_path === "string" && dato.poster_path.length <= 200 &&
    CARTEL_SEGURO.test(dato.poster_path) ? CARTEL_BASE + dato.poster_path : null;
  return {
    id: dato.id,
    titulo,
    anio: anio ? Number(anio) : null,
    cartel,
    idioma: typeof dato.original_language === "string" ? dato.original_language : null,
    generos: dato.genre_ids.filter(id => Object.hasOwn(GENEROS, id)),
    nota: Number.isFinite(dato.vote_average) ? Math.min(10, Math.max(0, dato.vote_average)) : 0,
    votos: Number.isSafeInteger(dato.vote_count) && dato.vote_count > 0 ? dato.vote_count : 0
  };
}

function leerLista(datos) {
  if (!Array.isArray(datos?.results)) throw new ErrorRecomendacion("RECOMENDACION_RESPUESTA_INVALIDA");
  return datos.results.map(normalizarCandidata).filter(Boolean);
}

const votosMinimos = ({ paises, idiomas }) =>
  paises.length || idiomas.length ? VOTOS_MINIMOS_ACOTADA : VOTOS_MINIMOS;

export function parametrosDescubrir({ plataformas, criterios, generos, separador, pagina,
  orden = "popularity.desc", votos = votosMinimos(criterios), equipo = [] }) {
  const parametros = {
    language: "es-ES",
    include_adult: false,
    include_video: false,
    watch_region: "ES",
    with_watch_providers: plataformas.join("|"),
    with_watch_monetization_types: "flatrate",
    "vote_count.gte": votos,
    sort_by: orden,
    page: pagina
  };
  if (equipo.length) parametros.with_crew = equipo.join("|");
  if (generos.length) parametros.with_genres = generos.join(separador);
  if (criterios.excluidos.length) parametros.without_genres = criterios.excluidos.join(",");
  if (criterios.paises.length) parametros.with_origin_country = criterios.paises.join("|");
  if (criterios.idiomas.length) parametros.with_original_language = criterios.idiomas.join("|");
  if (criterios.duracionMaxima) {
    // Una duración 0 en TMDB significa «desconocida».
    parametros["with_runtime.gte"] = 1;
    parametros["with_runtime.lte"] = criterios.duracionMaxima;
  }
  if (criterios.periodo?.desde) parametros["primary_release_date.gte"] = `${criterios.periodo.desde}-01-01`;
  if (criterios.periodo?.hasta) parametros["primary_release_date.lte"] = `${criterios.periodo.hasta}-12-31`;
  return parametros;
}

function cumpleCriterios(candidata, criterios, votos = votosMinimos(criterios)) {
  const { generos, excluidos, idiomas, periodo } = criterios;
  if (idiomas.length && !idiomas.includes(candidata.idioma)) return false;
  if (candidata.generos.some(id => excluidos.includes(id))) return false;
  if (generos.length && !candidata.generos.some(id => generos.includes(id))) return false;
  if (periodo) {
    if (candidata.anio === null) return false;
    if (periodo.desde && candidata.anio < periodo.desde) return false;
    if (periodo.hasta && candidata.anio > periodo.hasta) return false;
  }
  return candidata.votos >= votos;
}

// Puntuación de 0 a 100, reproducible: el azar se suma aparte. Ver docs/sprint4/S2-04-recomendador.md.
export function puntuar(candidata, { criterios, recientes, relacionadas }) {
  const pedidos = criterios.generos;
  const cumplidos = candidata.generos.filter(id => pedidos.includes(id)).length;
  // Un drama puro encaja mejor en «drama» que un thriller con drama como etiqueta secundaria.
  const descripcion = cumplidos
    ? cumplidos / pedidos.length * (0.7 + 0.3 * cumplidos / candidata.generos.length) : 0;
  const afinidad = recientes.filter(reciente =>
    reciente.generos.some(genero => candidata.generos.includes(genero.id))).length / recientes.length;
  const relacion = relacionadas.length / recientes.length;
  // Media ponderada: pocas valoraciones pesan menos.
  const nota = (candidata.nota * candidata.votos + NOTA_MEDIA * 500) / (candidata.votos + 500);
  return PESOS.descripcion * descripcion + PESOS.afinidad * afinidad +
    PESOS.relacionada * relacion + PESOS.calidad * (nota / 10);
}

const enumerar = nombres => new Intl.ListFormat("es", { type: "conjunction" }).format(nombres);
const alternar = nombres => new Intl.ListFormat("es", { type: "disjunction" }).format(nombres);
const citar = peliculas => enumerar(peliculas.map(pelicula => `«${pelicula.titulo}»`));

function explicarEstilo({ nombre, cercanas, generos }) {
  if (cercanas.length) return [`TMDB la relaciona con ${citar(cercanas)}, de ${nombre}.`];
  return [`No es de ${nombre}, pero comparte ${enumerar(generos.map(id => GENEROS[id]))} e idioma con su cine.`];
}

export function explicar(candidata, { criterios, recientes, relacionadas, dirigidaPor = [], estilo }) {
  const motivos = [];
  if (dirigidaPor.length) motivos.push(`Dirigida por ${enumerar(dirigidaPor)}.`);
  if (estilo) motivos.push(...explicarEstilo(estilo));
  const pedidos = candidata.generos.filter(id => criterios.generos.includes(id));
  if (pedidos.length) motivos.push(`Coincide con lo que pides: ${enumerar(pedidos.map(id => GENEROS[id]))}.`);
  if (criterios.paises.length) motivos.push(`Es una producción de ${alternar(criterios.paises.map(id => PAISES[id]))}.`);
  if (criterios.idiomas.length) motivos.push(`Su idioma original es el ${IDIOMAS[candidata.idioma]}.`);
  if (criterios.duracionMaxima) motivos.push(`Dura como máximo ${criterios.duracionMaxima} minutos.`);
  if (criterios.periodo) motivos.push(`Se estrenó en ${candidata.anio}, dentro de la época que buscas.`);
  if (relacionadas.length) {
    motivos.push(`TMDB la relaciona con ${citar(relacionadas)}, de tus últimas películas vistas.`);
  } else {
    const afines = recientes.filter(reciente =>
      reciente.generos.some(genero => candidata.generos.includes(genero.id)));
    if (afines.length) motivos.push(`Comparte género con ${citar(afines)}, de tus últimas películas vistas.`);
  }
  if (!motivos.length) {
    motivos.push(`No es de ${enumerar(criterios.excluidos.map(id => GENEROS[id]))}, como has pedido.`);
  }
  return motivos;
}

export function crearServicioRecomendaciones({
  adaptador, detalle, disponibilidad, preferencias, recientes: repositorioRecientes,
  reloj = () => new Date(), azar = Math.random
}) {
  async function candidatasDescubiertas(plataformas, criterios, recientes) {
    // Sin géneros pedidos, orientan la búsqueda los de las películas recientes.
    const generos = criterios.generos.length ? criterios.generos : [...new Set(
      recientes.flatMap(reciente => reciente.generos.map(genero => genero.id))
    )].filter(id => Object.hasOwn(GENEROS, id) && !criterios.excluidos.includes(id));
    const consultas = [{ separador: "|", pagina: 1 }, { separador: "|", pagina: 2 },
      { separador: "|", pagina: 1, orden: "vote_average.desc" }];
    if (criterios.generos.length > 1) consultas.push({ separador: ",", pagina: 1 });
    const respuestas = await Promise.all(consultas.map(consulta => adaptador.consultar(
      "/discover/movie", parametrosDescubrir({ plataformas, criterios, generos, ...consulta }))));
    return respuestas.flatMap(leerLista);
  }

  async function candidatasRelacionadas(reciente) {
    try {
      return leerLista(await adaptador.consultar(
        `/movie/${reciente.id}/recommendations`, { language: "es-ES", page: 1 }));
    } catch (error) {
      if (error?.codigo === "TMDB_NO_ENCONTRADO") return [];
      throw error;
    }
  }

  // Películas suyas en las plataformas de la cuenta, y otras cercanas por género, idioma o relación en TMDB.
  async function candidatasDirector(plataformas, criterios, directores) {
    const equipo = directores.map(({ id }) => id);
    const perfiles = directores.map(director => ({ ...perfilDirector(director), nombre: director.nombre }));
    const descubrir = (opciones, criteriosConsulta = criterios) => adaptador.consultar("/discover/movie",
      parametrosDescubrir({ plataformas, criterios: criteriosConsulta, pagina: 1, ...opciones })).then(leerLista);
    const propias = [1, 2].map(pagina => descubrir({
      generos: criterios.generos, separador: "|", equipo, votos: VOTOS_MINIMOS_DIRECTOR, pagina }));
    const afines = perfiles.map(async perfil => {
      const generos = (criterios.generos.length ? criterios.generos : perfil.generos)
        .filter(id => !criterios.excluidos.includes(id));
      const acotados = criterios.idiomas.length || criterios.paises.length || !perfil.idioma
        ? criterios : { ...criterios, idiomas: [perfil.idioma] };
      const [parecidas, ...relacionadas] = await Promise.all([
        generos.length ? descubrir({ generos, separador: "," }, acotados) : [],
        ...perfil.destacadas.map(candidatasRelacionadas)
      ]);
      const porId = new Map(parecidas.filter(candidata => candidata.idioma === perfil.idioma)
        .map(candidata => [candidata.id, { candidata, estilo: { nombre: perfil.nombre, cercanas: [], generos } }]));
      relacionadas.forEach((lista, indice) => lista.forEach(candidata => {
        // Igual que con las recientes: sin duración ni país, solo refuerzan.
        const entrada = porId.get(candidata.id) ?? (criterios.duracionMaxima || criterios.paises.length ? null
          : { candidata, estilo: { nombre: perfil.nombre, cercanas: [], generos: [] } });
        if (!entrada) return;
        entrada.estilo.cercanas.push(perfil.destacadas[indice]);
        porId.set(candidata.id, entrada);
      }));
      return [...porId.values()];
    });
    const [listasPropias, listasAfines] = await Promise.all([Promise.all(propias), Promise.all(afines)]);
    // «with_crew» incluye cualquier oficio: solo valen las que constan como dirigidas.
    const nombresDe = id => directores.filter(({ peliculas }) => peliculas.some(p => p.id === id))
      .map(({ nombre }) => nombre);
    return {
      propias: listasPropias.flat().map(candidata => ({ candidata, dirigidaPor: nombresDe(candidata.id) }))
        .filter(({ dirigidaPor }) => dirigidaPor.length),
      afines: listasAfines.flat().filter(({ candidata }) => !nombresDe(candidata.id).length)
    };
  }

  async function plataformasIncluidas(id, usuarioId) {
    try {
      return (await disponibilidad.obtener(String(id), usuarioId)).incluidas;
    } catch (error) {
      // Una ficha retirada o mal formada se descarta; un fallo de TMDB sí se comunica.
      if (["PELICULA_NO_ENCONTRADA", "RESPUESTA_PROVEEDOR_INVALIDA"].includes(error?.codigo)) return [];
      throw error;
    }
  }

  // Confirma la disponibilidad de las candidatas, en orden y de tres en tres.
  async function confirmar(ordenadas, maximo, usuarioId) {
    const peliculas = [];
    for (let i = 0; i < ordenadas.length && peliculas.length < maximo; i += TOTAL_RECOMENDACIONES) {
      const grupo = ordenadas.slice(i, i + TOTAL_RECOMENDACIONES);
      const incluidas = await Promise.all(grupo.map(({ candidata }) =>
        plataformasIncluidas(candidata.id, usuarioId)));
      grupo.forEach(({ candidata, contexto }, indice) => {
        if (!incluidas[indice].length || peliculas.length === maximo) return;
        const { id, titulo, anio, cartel } = candidata;
        peliculas.push({ id, titulo, anio, cartel,
          motivos: explicar(candidata, contexto), plataformas: incluidas[indice] });
      });
    }
    return peliculas;
  }

  return Object.freeze({
    async recomendar(usuarioId, cuerpo) {
      const { descripcion, mostradas } = validarPeticion(cuerpo);
      const criterios = interpretarDescripcion(descripcion, { anioActual: reloj().getFullYear() });
      const entendido = {
        generos: criterios.generos.map(id => GENEROS[id]),
        excluidos: criterios.excluidos.map(id => GENEROS[id]),
        paises: criterios.paises.map(id => PAISES[id]),
        idiomas: criterios.idiomas.map(id => IDIOMAS[id]),
        duracionMaxima: criterios.duracionMaxima,
        periodo: criterios.periodo
      };
      const responder = (motivo, peliculas = []) =>
        ({ region: "ES", entendido, peliculas, motivo, mensaje: motivo ? MENSAJES[motivo] : null });

      const { plataformas } = await preferencias.obtener(usuarioId);
      if (!plataformas.length) return responder("SIN_PLATAFORMAS");
      const idsRecientes = await repositorioRecientes.obtener(usuarioId);
      if (idsRecientes.length !== TOTAL_RECIENTES) return responder("SIN_RECIENTES");
      const directores = await resolverDirectores(adaptador, criterios.personas, normalizarCandidata);
      entendido.directores = directores.map(({ nombre }) => nombre);
      if (!criterios.reconocida && !directores.length) return responder("DESCRIPCION_NO_RECONOCIDA");

      let recientes;
      try {
        recientes = await Promise.all(idsRecientes.map(id => detalle.obtener(String(id))));
      } catch (error) {
        // Si TMDB retiró una de las tres, hay que sustituirla antes de recomendar.
        if (error?.codigo === "PELICULA_NO_ENCONTRADA") return responder("SIN_RECIENTES");
        throw error;
      }

      // Ordena por puntos; las ya mostradas quedan al final: solo vuelven si no hay bastantes nuevas.
      const ordenar = (entradas, votos) => entradas
        .filter(({ candidata }) => !idsRecientes.includes(candidata.id) && cumpleCriterios(candidata, criterios, votos))
        .map(({ candidata, relacionadas = [], dirigidaPor, estilo }) => {
          const contexto = { criterios, recientes, relacionadas, dirigidaPor, estilo };
          return { candidata, contexto, repetida: mostradas.includes(candidata.id),
            puntos: puntuar(candidata, contexto) + PESOS.relacionada * Math.min(2, estilo?.cercanas.length ?? 0) +
              azar() * VARIACION };
        })
        .sort((a, b) => a.repetida - b.repetida || b.puntos - a.puntos ||
          b.candidata.votos - a.candidata.votos || a.candidata.id - b.candidata.id);
      const terminar = peliculas => {
        if (!peliculas.length) return responder("SIN_COINCIDENCIAS");
        if (peliculas.length < TOTAL_RECOMENDACIONES) return responder("POCAS_COINCIDENCIAS", peliculas);
        return responder(peliculas.some(({ id }) => mostradas.includes(id)) ? "REPETIDAS" : null, peliculas);
      };

      if (directores.length) {
        const { propias, afines } = await candidatasDirector(plataformas, criterios, directores);
        const unicas = entradas => [...new Map(entradas.map(e => [e.candidata.id, e])).values()];
        const mitad = COMPROBACIONES_MAXIMAS / 2;
        const suyas = ordenar(unicas(propias), VOTOS_MINIMOS_DIRECTOR).slice(0, mitad);
        const cercanas = ordenar(unicas(afines)).slice(0, mitad);
        const [confirmadas, parecidas] = await Promise.all([
          confirmar(suyas, TOTAL_RECOMENDACIONES, usuarioId), confirmar(cercanas, TOTAL_RECOMENDACIONES, usuarioId)]);
        const nueva = ({ id }) => !mostradas.includes(id);
        const nuevas = confirmadas.filter(nueva);
        // Dos suyas y una cercana; si falta alguna, se completa con las nuevas y después con las repetidas.
        const elegidas = [...new Map([...nuevas.slice(0, PROPIAS_DIRECTOR), ...parecidas.filter(nueva).slice(0, 1),
          ...nuevas, ...parecidas.filter(nueva), ...confirmadas, ...parecidas].map(p => [p.id, p])).values()]
          .slice(0, TOTAL_RECOMENDACIONES)
          .sort((a, b) => confirmadas.includes(b) - confirmadas.includes(a));
        if (elegidas.length && !confirmadas.length) return responder("DIRECTOR_SIN_DISPONIBLES", elegidas);
        return terminar(elegidas);
      }

      const [descubiertas, ...relacionadasPorReciente] = await Promise.all([
        candidatasDescubiertas(plataformas, criterios, recientes),
        ...recientes.map(candidatasRelacionadas)
      ]);

      const candidatas = new Map();
      const anotar = (candidata, reciente) => {
        const entrada = candidatas.get(candidata.id) ?? { candidata, relacionadas: [] };
        if (reciente && !entrada.relacionadas.includes(reciente)) entrada.relacionadas.push(reciente);
        candidatas.set(candidata.id, entrada);
      };
      descubiertas.forEach(candidata => anotar(candidata));
      relacionadasPorReciente.forEach((lista, indice) => lista.forEach(candidata => {
        // Ese listado no trae duración ni país: si se piden, solo refuerza las ya filtradas.
        if (!(criterios.duracionMaxima || criterios.paises.length) || candidatas.has(candidata.id)) anotar(candidata, recientes[indice]);
      }));

      // Se confirma la disponibilidad de cada propuesta antes de mostrarla.
      const ordenadas = ordenar([...candidatas.values()]).slice(0, COMPROBACIONES_MAXIMAS);
      return terminar(await confirmar(ordenadas, TOTAL_RECOMENDACIONES, usuarioId));
    }
  });
}
