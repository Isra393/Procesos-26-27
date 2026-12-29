import { ErrorDatos } from "./errores-datos.js";
import { ID_PELICULA_MAXIMO } from "./detalle-pelicula.js";
import { usuarioPreferenciasNoEncontrado, validarUsuarioPreferencias } from "./preferencias-plataformas.js";

export const TOTAL_RECIENTES = 3;

function recientesInvalidas() {
  return new ErrorDatos("RECIENTES_INVALIDAS", "Elige tres películas distintas.");
}

// La posición importa: la primera es la última película vista.
// Una lista vacía borra la selección; una o dos películas no se admiten.
export function normalizarRecientes(ids) {
  if (!Array.isArray(ids) || ![0, TOTAL_RECIENTES].includes(ids.length) ||
      Array.from(ids).some(id => !Number.isInteger(id) || id < 1 || id > ID_PELICULA_MAXIMO) ||
      new Set(ids).size !== ids.length) {
    throw recientesInvalidas();
  }
  return [...ids];
}

export function validarCuerpoRecientes(cuerpo) {
  if (!cuerpo || typeof cuerpo !== "object" || Array.isArray(cuerpo) ||
      Object.keys(cuerpo).length !== 1 || !Object.hasOwn(cuerpo, "peliculas")) {
    throw recientesInvalidas();
  }
  return normalizarRecientes(cuerpo.peliculas);
}

// Repositorio en memoria con el mismo contrato que el de PostgreSQL.
export class PeliculasRecientes {
  constructor(datosUsuarios) {
    this.datosUsuarios = datosUsuarios;
    this.recientes = new Map();
  }

  async comprobarUsuario(usuarioId) {
    validarUsuarioPreferencias(usuarioId);
    const usuario = await this.datosUsuarios.buscarPorId(usuarioId);
    if (!usuario || usuario.eliminado) throw usuarioPreferenciasNoEncontrado();
  }

  async obtener(usuarioId) {
    await this.comprobarUsuario(usuarioId);
    return [...(this.recientes.get(usuarioId) ?? [])];
  }

  async guardar(usuarioId, ids) {
    const peliculas = normalizarRecientes(ids);
    await this.comprobarUsuario(usuarioId);
    this.recientes.set(usuarioId, peliculas);
    return [...peliculas];
  }
}

// Completa los identificadores guardados con datos reales del catálogo.
export function crearServicioRecientes(repositorio, detalle) {
  const resumir = ({ id, titulo, anio, cartel }) => ({ id, titulo, anio, cartel });

  return Object.freeze({
    async obtener(usuarioId) {
      const ids = await repositorio.obtener(usuarioId);
      return {
        peliculas: await Promise.all(ids.map(async id => {
          try {
            return resumir(await detalle.obtener(String(id)));
          } catch (error) {
            // Retirada de TMDB: se conserva el hueco para que se pueda sustituir.
            if (error?.codigo === "PELICULA_NO_ENCONTRADA") {
              return { id, titulo: null, anio: null, cartel: null };
            }
            throw error;
          }
        }))
      };
    },

    async guardar(usuarioId, ids) {
      const validos = normalizarRecientes(ids);
      // Primero se comprueba que existen; así un fallo no altera lo guardado.
      const peliculas = await Promise.all(validos.map(async id =>
        resumir(await detalle.obtener(String(id)))));
      await repositorio.guardar(usuarioId, validos);
      return { peliculas };
    }
  });
}
