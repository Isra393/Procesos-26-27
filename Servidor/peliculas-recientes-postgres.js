import { normalizarRecientes } from "./peliculas-recientes.js";
import { usuarioPreferenciasNoEncontrado, validarUsuarioPreferencias } from "./preferencias-plataformas.js";

export class PeliculasRecientesPostgres {
  constructor(pool) {
    this.pool = pool;
  }

  async obtener(usuarioId) {
    validarUsuarioPreferencias(usuarioId);
    const { rows } = await this.pool.query(
      `SELECT r.pelicula_id FROM usuarios u
       LEFT JOIN peliculas_recientes r ON r.usuario_id = u.id
       WHERE u.id = $1 AND u.eliminado = FALSE
       ORDER BY r.posicion`,
      [usuarioId]
    );
    if (!rows.length) throw usuarioPreferenciasNoEncontrado();
    return rows.flatMap(fila => fila.pelicula_id === null ? [] : [fila.pelicula_id]);
  }

  async guardar(usuarioId, ids) {
    validarUsuarioPreferencias(usuarioId);
    const peliculas = normalizarRecientes(ids);
    const cliente = await this.pool.connect();
    let descartar = false;
    try {
      await cliente.query("BEGIN");
      // Serializa los reemplazos de la misma cuenta.
      const usuario = await cliente.query(
        "SELECT id FROM usuarios WHERE id = $1 AND eliminado = FALSE FOR UPDATE",
        [usuarioId]
      );
      if (!usuario.rows.length) throw usuarioPreferenciasNoEncontrado();
      await cliente.query("DELETE FROM peliculas_recientes WHERE usuario_id = $1", [usuarioId]);
      if (peliculas.length) {
        await cliente.query(
          `INSERT INTO peliculas_recientes (usuario_id, posicion, pelicula_id)
           SELECT $1, posicion, pelicula_id
           FROM unnest($2::integer[]) WITH ORDINALITY AS t(pelicula_id, posicion)`,
          [usuarioId, peliculas]
        );
      }
      await cliente.query("COMMIT");
      return peliculas;
    } catch (error) {
      try { await cliente.query("ROLLBACK"); }
      catch { descartar = true; }
      throw error;
    } finally {
      cliente.release(descartar);
    }
  }
}
