import { randomUUID } from "node:crypto";
import { DatosUsuarios } from "../Servidor/datos.js";
import { PeliculasRecientes } from "../Servidor/peliculas-recientes.js";
import { definirContratoRecientes } from "../integracion/contrato-recientes.js";

definirContratoRecientes(async () => {
  const datos = new DatosUsuarios();
  const ids = [randomUUID(), randomUUID()];
  for (const id of ids) await datos.guardar({
    id, nombre: "Prueba", email: `${id}@example.invalid`, confirmado: true, eliminado: false
  });
  return {
    ids, repositorio: new PeliculasRecientes(datos),
    async eliminar(id) { await datos.guardar({ ...(await datos.buscarPorId(id)), eliminado: true }); },
    async cerrar() {}
  };
});
