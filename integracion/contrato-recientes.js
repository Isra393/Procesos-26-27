import test from "node:test";
import assert from "node:assert/strict";

export function definirContratoRecientes(crearContexto) {
  test("recientes: guarda el orden, reemplaza, vacía y separa cuentas", async () => {
    const ctx = await crearContexto();
    try {
      const { repositorio: repo, ids: [a, b] } = ctx;
      assert.deepEqual(await repo.obtener(a), []);
      const entrada = [603, 11, 550];
      const guardadas = await repo.guardar(a, entrada);
      entrada.push(1);
      guardadas.push(2);
      assert.deepEqual(await repo.obtener(a), [603, 11, 550]);
      assert.deepEqual(await repo.obtener(b), []);
      // Reordenar y sustituir una no choca con la restricción de duplicados.
      await repo.guardar(a, [11, 603, 27205]);
      assert.deepEqual(await repo.obtener(a), [11, 603, 27205]);
      await repo.guardar(b, [603, 11, 550]);
      await repo.guardar(a, []);
      assert.deepEqual(await repo.obtener(a), []);
      assert.deepEqual(await repo.obtener(b), [603, 11, 550]);
    } finally { await ctx.cerrar(); }
  });

  test("recientes: duplicadas, incompletas o inválidas no alteran lo guardado", async () => {
    const ctx = await crearContexto();
    try {
      const { repositorio: repo, ids: [a] } = ctx;
      await repo.guardar(a, [1, 2, 3]);
      for (const invalida of [null, {}, [1], [1, 2], [1, 2, 3, 4], [1, 1, 2], ["1", 2, 3],
        [0, 1, 2], [1.5, 2, 3], [2147483648, 1, 2], new Array(3)]) {
        await assert.rejects(repo.guardar(a, invalida), { codigo: "RECIENTES_INVALIDAS" });
      }
      assert.deepEqual(await repo.obtener(a), [1, 2, 3]);
    } finally { await ctx.cerrar(); }
  });

  test("recientes: una cuenta eliminada o desconocida no accede", async () => {
    const ctx = await crearContexto();
    try {
      const { repositorio: repo, ids: [a] } = ctx;
      await repo.guardar(a, [1, 2, 3]);
      await ctx.eliminar(a);
      for (const id of [a, "desconocido'; SELECT 1; --"]) {
        await assert.rejects(repo.obtener(id), { codigo: "USUARIO_NO_ENCONTRADO" });
        await assert.rejects(repo.guardar(id, []), { codigo: "USUARIO_NO_ENCONTRADO" });
      }
    } finally { await ctx.cerrar(); }
  });
}
