import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { crearAplicacion } from "../Servidor/api.js";
import { DatosUsuarios } from "../Servidor/datos.js";
import { Sesiones } from "../Servidor/sesiones.js";
import { crearServicioDetalle } from "../Servidor/detalle-pelicula.js";
import { ErrorCatalogoTMDB } from "../Servidor/catalogo-tmdb.js";
import { validarPeticion } from "../Servidor/recomendador.js";
import { crearRegistroActividad } from "../Servidor/actividad.js";

const privado = "texto-privado-no-divulgar";

async function conAPI(comprobar, opciones = {}) {
  const datos = new DatosUsuarios(), sesiones = new Sesiones(), registros = [];
  const control = { llamadas: 0, error: null };
  const detalle = crearServicioDetalle({ async consultar(ruta) {
    control.llamadas++;
    if (control.error) throw new ErrorCatalogoTMDB(control.error);
    const id = Number(ruta.split("/").at(-1));
    if (id === 404) throw new ErrorCatalogoTMDB("TMDB_NO_ENCONTRADO");
    return { id, title: `Película ${id}`, release_date: "1999-01-01", genres: [], overview: "No se devuelve" };
  } });
  const recomendaciones = { async recomendar(usuarioId, cuerpo) {
    validarPeticion(cuerpo);
    if (control.error) throw new ErrorCatalogoTMDB(control.error);
    return { usuarioId };
  } };
  const { servidor } = crearAplicacion({ datos, sesiones, detalle, recomendaciones, cookieSegura: false,
    registrarActividad: crearRegistroActividad({ escribir: linea => registros.push(linea) }), ...opciones });
  servidor.listen(0, "127.0.0.1");
  await once(servidor, "listening");
  const base = `http://127.0.0.1:${servidor.address().port}`;
  try {
    await comprobar({
      control, registros,
      async cuenta(confirmado = true) {
        const id = randomUUID();
        await datos.guardar({ id, nombre: "P", email: `${id}@example.invalid`, confirmado, eliminado: false });
        return { id, cookie: `cinematch_sesion=${await sesiones.crear(id)}` };
      },
      async pedir(ruta, cookie, metodo = "GET", cuerpo, headers = {}) {
        const respuesta = await fetch(base + ruta, { method: metodo, headers: {
          ...(cookie && { Cookie: cookie }), "X-CineMatch": "1",
          ...(cuerpo !== undefined && { "Content-Type": "application/json" }), ...headers },
        body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
        return { estado: respuesta.status, allow: respuesta.headers.get("allow"), cuerpo: await respuesta.json() };
      }
    });
  } finally {
    servidor.closeAllConnections();
    await new Promise(resolve => servidor.close(resolve));
  }
}

const R = "/api/recientes", C = "/api/recomendaciones";

test("API recientes y recomendaciones: exigen cuenta activa, método y cabecera", async () => {
  await conAPI(async ({ cuenta, pedir, control }) => {
    const pendiente = await cuenta(false);
    for (const cookie of [null, pendiente.cookie]) {
      assert.equal((await pedir(R, cookie)).estado, 401);
      assert.equal((await pedir(R, cookie, "PUT", { peliculas: [1, 2, 3] })).estado, 401);
      assert.equal((await pedir(C, cookie, "POST", { descripcion: "comedia" })).estado, 401);
    }
    const { cookie } = await cuenta();
    const sinCabecera = { "X-CineMatch": "" };
    assert.equal((await pedir(R, cookie, "PUT", { peliculas: [1, 2, 3] }, sinCabecera)).estado, 403);
    assert.equal((await pedir(C, cookie, "POST", { descripcion: "comedia" }, sinCabecera)).estado, 403);
    assert.equal((await pedir(R, cookie, "DELETE")).allow, "GET, PUT");
    assert.equal((await pedir(C, cookie)).allow, "POST");
    assert.equal(control.llamadas, 0);
  });
});

test("API recientes: guarda y recupera solo la selección propia", async () => {
  await conAPI(async ({ cuenta, pedir }) => {
    const a = await cuenta(), b = await cuenta();
    const guardado = await pedir(R, a.cookie, "PUT", { peliculas: [603, 11, 550] });
    assert.equal(guardado.estado, 200);
    assert.deepEqual(guardado.cuerpo.peliculas[0], { id: 603, titulo: "Película 603", anio: 1999, cartel: null });
    assert.deepEqual((await pedir(R, a.cookie)).cuerpo, guardado.cuerpo);
    assert.deepEqual((await pedir(R, b.cookie)).cuerpo, { peliculas: [] });
    // Un intento de indicar otra cuenta se rechaza y no cambia nada.
    assert.equal((await pedir(R, b.cookie, "PUT", { peliculas: [1, 2, 3], usuarioId: a.id })).estado, 400);
    assert.equal((await pedir(`${R}?usuarioId=${a.id}`, b.cookie)).estado, 400);
    assert.deepEqual((await pedir(R, a.cookie)).cuerpo, guardado.cuerpo);
  });
});

test("API recientes: entradas inválidas y fallos de TMDB conservan lo guardado", async () => {
  await conAPI(async ({ cuenta, pedir, control }) => {
    const { cookie } = await cuenta();
    await pedir(R, cookie, "PUT", { peliculas: [1, 2, 3] });
    for (const peliculas of [[1, 2], [1, 1, 2], ["1", 2, 3], null]) {
      const { estado, cuerpo } = await pedir(R, cookie, "PUT", { peliculas });
      assert.deepEqual([estado, cuerpo.codigo], [400, "RECIENTES_INVALIDAS"]);
    }
    assert.equal((await pedir(R, cookie, "PUT", { peliculas: [1, 2, 404] })).estado, 404);
    control.error = "TMDB_TIMEOUT";
    assert.equal((await pedir(R, cookie, "PUT", { peliculas: [4, 5, 6] })).estado, 504);
    control.error = null;
    assert.deepEqual((await pedir(R, cookie)).cuerpo.peliculas.map(p => p.id), [1, 2, 3]);
  });
});

test("API recomendaciones: usa la sesión, valida el texto y no lo registra", async () => {
  await conAPI(async ({ cuenta, pedir, control, registros }) => {
    const { id, cookie } = await cuenta();
    assert.deepEqual((await pedir(C, cookie, "POST", { descripcion: `comedia ${privado}` })).cuerpo, { usuarioId: id });
    for (const cuerpo of [{}, { descripcion: " " }, { descripcion: 5 }, { descripcion: "x".repeat(301) },
      { descripcion: "a\u0000b" }, { descripcion: "comedia", usuarioId: "otro" }]) {
      const respuesta = await pedir(C, cookie, "POST", cuerpo);
      assert.deepEqual([respuesta.estado, respuesta.cuerpo.codigo], [400, "DESCRIPCION_INVALIDA"]);
    }
    for (const mostradas of ["1", null, [0], ["1"], [1.5], Array(61).fill(1)]) {
      const respuesta = await pedir(C, cookie, "POST", { descripcion: "comedia", mostradas });
      assert.deepEqual([respuesta.estado, respuesta.cuerpo.codigo], [400, "MOSTRADAS_INVALIDAS"]);
    }
    assert.equal((await pedir(C, cookie, "POST", { descripcion: "comedia", mostradas: [1, 2] })).estado, 200);
    for (const [codigo, estado] of [["TMDB_TIMEOUT", 504], ["TMDB_LIMITE", 503], ["TMDB_RED", 502]]) {
      control.error = codigo;
      assert.equal((await pedir(C, cookie, "POST", { descripcion: "comedia" })).estado, estado);
    }
    assert.equal(registros.join("").includes(privado), false);
    assert.ok(registros.some(linea => JSON.parse(linea).ruta === C));
  });
});

test("API recientes y recomendaciones: 503 si el catálogo no está configurado", async () => {
  await conAPI(async ({ cuenta, pedir }) => {
    const { cookie } = await cuenta();
    assert.equal((await pedir(R, cookie)).cuerpo.codigo, "CATALOGO_NO_CONFIGURADO");
    assert.equal((await pedir(C, cookie, "POST", { descripcion: "comedia" })).estado, 503);
  }, { detalle: null, recomendaciones: null });
});
