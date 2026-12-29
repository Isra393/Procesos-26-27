import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { crearPool } from "../Servidor/conexion.js";
import { PeliculasRecientesPostgres } from "../Servidor/peliculas-recientes-postgres.js";
import { definirContratoRecientes } from "./contrato-recientes.js";

async function crearContexto() {
  const pool = crearPool();
  const ids = [randomUUID(), randomUUID()];
  for (const id of ids) await pool.query(
    "INSERT INTO usuarios(id,nombre,email,confirmado) VALUES($1,'Prueba',$2,TRUE)",
    [id, `${id}@example.invalid`]);
  return {
    pool, ids, repositorio: new PeliculasRecientesPostgres(pool),
    async eliminar(id) { await pool.query("UPDATE usuarios SET eliminado=TRUE WHERE id=$1", [id]); },
    async cerrar() {
      try { await pool.query("DELETE FROM usuarios WHERE id=ANY($1::text[])", [ids]); }
      finally { await pool.end(); }
    }
  };
}

definirContratoRecientes(crearContexto);

test("PostgreSQL: recientes persisten entre pools y los reemplazos concurrentes no se mezclan", async () => {
  const ctx = await crearContexto();
  const segundo = crearPool();
  try {
    const otro = new PeliculasRecientesPostgres(segundo);
    const selecciones = [[1, 2, 3], [3, 2, 1], [4, 5, 6], [2, 7, 4]];
    await Promise.all(selecciones.map((ids, i) => (i % 2 ? otro : ctx.repositorio).guardar(ctx.ids[0], ids)));
    const final = JSON.stringify(await otro.obtener(ctx.ids[0]));
    assert.ok(selecciones.some(ids => JSON.stringify(ids) === final));
  } finally { await segundo.end(); await ctx.cerrar(); }
});

test("PostgreSQL: las restricciones protegen posición, identificador, duplicados y cuenta", async () => {
  const ctx = await crearContexto();
  try {
    const [id] = ctx.ids;
    const insertar = (...valores) => ctx.pool.query(
      "INSERT INTO peliculas_recientes(usuario_id,posicion,pelicula_id) VALUES($1,$2,$3)", valores);
    await insertar(id, 1, 10);
    await assert.rejects(insertar(id, 1, 11), { code: "23505" });
    await assert.rejects(insertar(id, 2, 10), { code: "23505" });
    await assert.rejects(insertar(id, 4, 11), { code: "23514" });
    await assert.rejects(insertar(id, 2, 0), { code: "23514" });
    await assert.rejects(insertar("desconocido", 1, 10), { code: "23503" });
  } finally { await ctx.cerrar(); }
});
