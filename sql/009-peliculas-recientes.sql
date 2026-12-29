BEGIN;

-- Tres últimas películas vistas por cuenta. Solo se guarda el identificador de
-- TMDB: título, año y cartel se consultan al leer.
CREATE TABLE IF NOT EXISTS peliculas_recientes (
  usuario_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  posicion SMALLINT NOT NULL CHECK (posicion BETWEEN 1 AND 3),
  pelicula_id INTEGER NOT NULL CHECK (pelicula_id > 0),
  PRIMARY KEY (usuario_id, posicion),
  UNIQUE (usuario_id, pelicula_id)
);

COMMIT;
