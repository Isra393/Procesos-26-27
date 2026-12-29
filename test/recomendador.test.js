import test from "node:test";
import assert from "node:assert/strict";
import { COMPROBACIONES_MAXIMAS, crearServicioRecomendaciones } from "../Servidor/recomendador.js";
import { crearServicioDetalle } from "../Servidor/detalle-pelicula.js";
import { crearServicioDisponibilidad } from "../Servidor/disponibilidad-pelicula.js";
import { ErrorCatalogoTMDB } from "../Servidor/catalogo-tmdb.js";

const peli = (id, genre_ids, extra = {}) => ({ id, title: `Película ${id}`, genre_ids,
  release_date: "2010-05-01", poster_path: null, vote_average: 7, vote_count: 1000, ...extra });

// TMDB simulado: detalle, disponibilidad y recomendador son los reales.
function crear({ descubrir = [], relacionadas = {}, proveedores = {}, plataformas = [8],
  recientes = [1, 2, 3], generosRecientes = [18], fallo, azar = () => 0, personas = {}, dirigidas = [], deEquipo = [] } = {}) {
  const llamadas = [];
  const adaptador = { async consultar(ruta, parametros) {
    llamadas.push({ ruta, parametros });
    if (fallo?.(ruta)) throw new ErrorCatalogoTMDB(fallo(ruta));
    if (ruta === "/search/person") return { results: personas[parametros.query] ?? [] };
    if (ruta.startsWith("/person/")) return { crew: dirigidas };
    if (ruta === "/discover/movie" && parametros.with_crew) return { results: parametros.page === 1 ? deEquipo : [] };
    if (ruta === "/discover/movie") return { results: parametros.page === 1 ? descubrir : [] };
    const [, id, resto] = ruta.match(/^\/movie\/(\d+)(.*)$/);
    if (resto === "/recommendations") return { results: relacionadas[id] ?? [] };
    if (resto === "/watch/providers") {
      return { id: Number(id), results: { ES: proveedores[id] ?? { flatrate: [{ provider_id: 8, provider_name: "Ocho" }] } } };
    }
    return { id: Number(id), title: `Vista ${id}`, release_date: "2000-01-01",
      genres: generosRecientes.map(g => ({ id: g, name: `G${g}` })) };
  } };
  const preferencias = { async obtener() { return { region: "ES", plataformas }; } };
  const servicio = crearServicioRecomendaciones({ adaptador, preferencias,
    detalle: crearServicioDetalle(adaptador), disponibilidad: crearServicioDisponibilidad(adaptador, preferencias),
    recientes: { async obtener() { return recientes; } }, reloj: () => new Date("2026-06-01"), azar });
  return { llamadas, pedir: (descripcion, mostradas) => servicio.recomendar("u", { descripcion, ...(mostradas && { mostradas }) }) };
}
const ids = respuesta => respuesta.peliculas.map(p => p.id);

test("recomendador: tres distintas, sin recientes y ordenadas por afinidad", async () => {
  const { pedir, llamadas } = crear({
    descubrir: [peli(1, [35, 10749]), peli(10, [35]), peli(11, [35, 10749]), peli(12, [35, 18]), peli(13, [35]), peli(11, [35, 10749])],
    relacionadas: { 1: [peli(13, [35])], 2: [peli(13, [35])] }
  });
  const respuesta = await pedir("comedia romántica");
  // 11 cumple los dos géneros; 12 comparte drama con las tres vistas; 13 la relaciona TMDB con dos.
  assert.deepEqual(ids(respuesta), [11, 12, 13]);
  assert.equal(respuesta.motivo, null);
  assert.deepEqual(respuesta.entendido.generos, ["comedia", "romance"]);
  assert.deepEqual(ids(await pedir("comedia romántica")), [11, 12, 13]);
  const descubrir = llamadas.find(l => l.ruta === "/discover/movie").parametros;
  assert.equal(descubrir.watch_region, "ES");
  assert.equal(descubrir.with_watch_providers, "8");
  assert.equal(descubrir.with_watch_monetization_types, "flatrate");
});

test("recomendador: los motivos solo citan datos que se cumplen", async () => {
  const { pedir } = crear({ descubrir: [peli(10, [35]), peli(12, [35, 18])], relacionadas: { 2: [peli(10, [35])] } });
  const porId = new Map((await pedir("comedia")).peliculas.map(p => [p.id, p]));
  assert.deepEqual(porId.get(10).motivos,
    ["Coincide con lo que pides: comedia.", "TMDB la relaciona con «Vista 2», de tus últimas películas vistas."]);
  assert.deepEqual(porId.get(12).motivos,
    ["Coincide con lo que pides: comedia.", "Comparte género con «Vista 1», «Vista 2» y «Vista 3», de tus últimas películas vistas."]);
  assert.deepEqual(porId.get(10).plataformas, [{ id: 8, nombre: "Ocho", logo: null }]);
});

test("recomendador: el país se pide a TMDB y una relacionada sin país conocido no se cuela", async () => {
  const { pedir, llamadas } = crear({ descubrir: [peli(10, [18], { vote_count: 40 })],
    relacionadas: { 1: [peli(11, [18]), peli(10, [18])] } });
  const respuesta = await pedir("Drama español");
  assert.deepEqual(ids(respuesta), [10]);
  assert.deepEqual(respuesta.entendido.paises, ["España"]);
  assert.ok(respuesta.peliculas[0].motivos.includes("Es una producción de España."));
  for (const { parametros } of llamadas.filter(l => l.ruta === "/discover/movie")) {
    assert.equal(parametros.with_origin_country, "ES");
  }
});

test("recomendador: el idioma se comprueba también en las relacionadas", async () => {
  const { pedir } = crear({ relacionadas: { 1: [peli(10, [18], { original_language: "en" }),
    peli(11, [18], { original_language: "es" })] } });
  const respuesta = await pedir("drama en español");
  assert.deepEqual(ids(respuesta), [11]);
  assert.ok(respuesta.peliculas[0].motivos.includes("Su idioma original es el español."));
});

test("recomendador: un drama puro va antes que un thriller con drama secundario", async () => {
  const { pedir } = crear({ generosRecientes: [35], descubrir: [peli(10, [28, 18, 9648, 53]), peli(11, [18])] });
  assert.deepEqual(ids(await pedir("drama")), [11, 10]);
});

test("recomendador: repetir la petición trae otras y avisa si tiene que repetir", async () => {
  const { pedir } = crear({ descubrir: [10, 11, 12, 13, 14, 15, 16].map(id => peli(id, [18])) });
  const primera = ids(await pedir("drama"));
  const segunda = await pedir("drama", primera);
  assert.equal(segunda.motivo, null);
  assert.equal(new Set([...primera, ...ids(segunda)]).size, 6);
  const tercera = await pedir("drama", [...primera, ...ids(segunda)]);
  assert.equal(tercera.peliculas.length, 3);
  assert.equal(ids(tercera)[0], 16);
  assert.equal(tercera.motivo, "REPETIDAS");
});

test("recomendador: el azar alterna parecidas pero no antepone una claramente peor", async () => {
  const valores = [0, 0, 0, 0.99, 0.99];
  const { pedir } = crear({ azar: () => valores.shift(), descubrir: [
    peli(10, [35, 10749]), peli(11, [35, 10749]), peli(12, [35, 10749]), peli(13, [35, 10749]), peli(14, [35])] });
  assert.deepEqual(ids(await pedir("comedia romántica")), [13, 10, 11]);
});

const autora = { id: 77, name: "Ana Ríos", known_for_department: "Directing", known_for: [{ vote_count: 500 }] };
const obra = (id, extra) => peli(id, [18, 53], { job: "Director", original_language: "es", ...extra });

test("director: dos suyas y una cercana a su estilo, con motivos comprobables", async () => {
  // 23 figura en su equipo, pero no la dirige: no puede presentarse como suya.
  const { pedir, llamadas } = crear({ personas: { "ana rios": [autora] },
    dirigidas: [obra(20, { vote_count: 900 }), obra(21), obra(22), obra(23, { job: "Producer" })],
    deEquipo: [20, 21, 22, 23].map(id => peli(id, [18, 53])),
    descubrir: [peli(30, [18, 53], { original_language: "es" }), peli(31, [18, 53], { original_language: "en" })],
    relacionadas: { 20: [peli(21, [18]), peli(32, [18])] } });
  const respuesta = await pedir("pelis de Ana Ríos");
  assert.deepEqual(ids(respuesta), [20, 21, 32]);
  assert.deepEqual(respuesta.entendido.directores, ["Ana Ríos"]);
  assert.ok(respuesta.peliculas[0].motivos.includes("Dirigida por Ana Ríos."));
  assert.ok(respuesta.peliculas[2].motivos.includes("TMDB la relaciona con «Película 20», de Ana Ríos."));
  assert.ok(!respuesta.peliculas[2].motivos.join().includes("Dirigida"));
  assert.equal(llamadas.find(l => l.parametros?.with_crew).parametros.with_crew, "77");

  const otra = await pedir("pelis de Ana Ríos", [20, 21, 32]);
  assert.deepEqual(ids(otra)[0], 22);
  assert.ok(ids(otra).includes(30));
  assert.ok(!ids(otra).includes(23) && !ids(otra).includes(31));
});

test("director: sin nada suyo disponible lo dice y propone cercanas", async () => {
  const { pedir } = crear({ personas: { rios: [autora] }, dirigidas: [obra(20)],
    descubrir: [30, 31, 32].map(id => peli(id, [18, 53], { original_language: "es" })) });
  const respuesta = await pedir("algo de Ríos");
  assert.equal(respuesta.motivo, "DIRECTOR_SIN_DISPONIBLES");
  assert.equal(respuesta.peliculas.length, 3);
  assert.ok(respuesta.peliculas[0].motivos[0].startsWith("No es de Ana Ríos, pero comparte"));
});

test("director: un actor, un apellido desconocido o un nombre inexistente no se dan por entendidos", async () => {
  for (const persona of [{ ...autora, known_for_department: "Acting" }, { ...autora, known_for: [] }]) {
    const respuesta = await crear({ personas: { rios: [persona] }, dirigidas: [obra(20)] }).pedir("algo de Ríos");
    assert.equal(respuesta.motivo, "DESCRIPCION_NO_RECONOCIDA");
  }
  const { pedir, llamadas } = crear({ descubrir: [peli(10, [18])] });
  assert.deepEqual((await pedir("drama de Fulano Inventado")).entendido.directores, []);
  assert.ok(llamadas.filter(l => l.ruta === "/search/person").length <= 4);
});

test("recomendador: alquiler, compra u otra plataforma no cuentan como incluida", async () => {
  const p = id => [{ provider_id: id, provider_name: `P${id}` }];
  const { pedir } = crear({ descubrir: [10, 11, 12, 13].map(id => peli(id, [35])),
    proveedores: { 10: { rent: p(8) }, 11: { buy: p(8) }, 12: { flatrate: p(9) } } });
  const respuesta = await pedir("comedia");
  assert.deepEqual(ids(respuesta), [13]);
  assert.equal(respuesta.motivo, "POCAS_COINCIDENCIAS");
});

test("recomendador: con dos, una o ninguna coincidencia no rellena", async () => {
  for (const [total, motivo] of [[2, "POCAS_COINCIDENCIAS"], [1, "POCAS_COINCIDENCIAS"], [0, "SIN_COINCIDENCIAS"]]) {
    const respuesta = await crear({ descubrir: [10, 11].slice(0, total).map(id => peli(id, [35])) }).pedir("comedia");
    assert.equal(respuesta.peliculas.length, total);
    assert.equal(respuesta.motivo, motivo);
    assert.ok(respuesta.mensaje);
  }
});

test("recomendador: respeta exclusiones y época también en las relacionadas", async () => {
  const { pedir, llamadas } = crear({ relacionadas: { 1: [
    peli(10, [35, 27], { release_date: "1985-01-01" }), peli(11, [35], { release_date: "1995-01-01" }),
    peli(12, [35], { release_date: "" }), peli(13, [35], { release_date: "1985-01-01" }),
    peli(14, [18], { release_date: "1985-01-01" })] } });
  assert.deepEqual(ids(await pedir("comedia de los años 80 sin terror")), [13]);
  const parametros = llamadas.find(l => l.ruta === "/discover/movie").parametros;
  assert.equal(parametros.without_genres, "27");
  assert.equal(parametros["primary_release_date.gte"], "1980-01-01");
  assert.equal(parametros["primary_release_date.lte"], "1989-12-31");
});

test("recomendador: con duración máxima no propone relacionadas de duración desconocida", async () => {
  const { pedir, llamadas } = crear({ descubrir: [peli(10, [35])], relacionadas: { 1: [peli(11, [35]), peli(10, [35])] } });
  const respuesta = await pedir("comedia de menos de 90 minutos");
  assert.deepEqual(ids(respuesta), [10]);
  assert.equal(llamadas.find(l => l.ruta === "/discover/movie").parametros["with_runtime.lte"], 90);
});

test("recomendador: descarta candidatas malformadas sin perder las válidas", async () => {
  const respuesta = await crear({ descubrir: [null, {}, peli(0, [35]), { ...peli(9, [35]), title: " " },
    { ...peli(8, [35]), genre_ids: null }, peli(10, [35])] }).pedir("comedia");
  assert.deepEqual(ids(respuesta), [10]);
});

test("recomendador: sin plataformas, sin recientes o sin entender el texto no consulta el catálogo", async () => {
  for (const [opciones, texto, motivo] of [
    [{ plataformas: [] }, "comedia", "SIN_PLATAFORMAS"], [{ recientes: [] }, "comedia", "SIN_RECIENTES"],
    [{}, "algo bueno", "DESCRIPCION_NO_RECONOCIDA"]]) {
    const { pedir, llamadas } = crear(opciones);
    const respuesta = await pedir(texto);
    assert.equal(respuesta.motivo, motivo);
    assert.deepEqual(respuesta.peliculas, []);
    assert.equal(llamadas.length, 0);
  }
});

test("recomendador: limita las comprobaciones de disponibilidad", async () => {
  const lista = Array.from({ length: 30 }, (_, i) => peli(100 + i, [35]));
  const { pedir, llamadas } = crear({ descubrir: lista,
    proveedores: Object.fromEntries(lista.map(p => [p.id, {}])) });
  assert.equal((await pedir("comedia")).motivo, "SIN_COINCIDENCIAS");
  assert.equal(llamadas.filter(l => l.ruta.endsWith("/watch/providers")).length, COMPROBACIONES_MAXIMAS);
});

test("recomendador: una reciente retirada pide sustituirla y un timeout se propaga", async () => {
  const retirada = crear({ fallo: ruta => ruta === "/movie/2" ? "TMDB_NO_ENCONTRADO" : null });
  assert.equal((await retirada.pedir("comedia")).motivo, "SIN_RECIENTES");
  const lento = crear({ descubrir: [peli(10, [35])], fallo: ruta => ruta.endsWith("providers") ? "TMDB_TIMEOUT" : null });
  await assert.rejects(lento.pedir("comedia"), { codigo: "TMDB_TIMEOUT" });
});
