# S2-04 — Tres recomendaciones personalizadas

Como usuario, quiero describir lo que me apetece y recibir hasta tres películas
incluidas en mis plataformas, con el motivo de cada una.

Es un algoritmo propio, por reglas y explicable. No usa un proveedor de IA, ni
servicios de pago, ni dependencias nuevas. No es la sugerencia aleatoria del PR #30: el azar solo
alterna películas de puntuación parecida.

## Reglas

1. **Entender la descripción** (máximo 300 caracteres) con un diccionario cerrado:
   géneros, géneros negados («sin terror»), país («drama español»), idioma original
   («drama en español»), duración máxima, época y director («pelis de Rodrigo
   Sorogoyen»; ver más abajo). Si no se
   reconoce nada, se dice y no se recomienda. Ante una contradicción gana lo que no
   se quiere ver. La interfaz muestra lo que se ha entendido.
2. **Reunir candidatas** de TMDB: catálogo de suscripción en España para las
   plataformas guardadas (por popularidad y por nota), y películas que TMDB relaciona con cada una de las tres
   últimas vistas.
3. **Filtrar:** fuera las tres vistas, los géneros excluidos, las de otra época, las
   que no tienen ninguno de los géneros pedidos y las que tienen menos de 100 votos
   (30 si se pide país o idioma, porque hay menos catálogo). Con duración o país solo
   valen las que TMDB ya filtró por ese dato.
4. **Puntuar de 0 a 100**, sumar entre 0 y 10 puntos de azar y ordenar. Así varían las
   propuestas parecidas sin que una claramente peor adelante a otra. Las ya mostradas
   en la visita van al final: repetir la petición trae otras y, si no quedan tres
   nuevas, se avisa de que se repite.
5. **Confirmar la disponibilidad** de cada propuesta: solo cuenta la suscripción en
   una plataforma guardada; alquiler y compra no valen. Se comprueban 12 como máximo.
6. **Mostrar hasta tres.** Si hay menos, se avisa; nunca se rellena.

| Componente | Puntos | Cálculo |
|---|---:|---|
| Descripción | 50 | Cobertura × (0,7 + 0,3 × foco) |
| Afinidad | 20 | Últimas vistas con las que comparte género ÷ 3 |
| Relación en TMDB | 20 | Últimas vistas con las que TMDB la relaciona ÷ 3 |
| Valoración | 10 | Media ponderada: `(nota·votos + 6,5·500) / (votos + 500)` ÷ 10 |

*Cobertura* es la parte de los géneros pedidos que cumple la película; *foco*, la parte
de los géneros de la película que se han pedido. Así, un drama puro (50) queda por
delante de un thriller con «drama» entre cuatro géneros (38,75).

Los pesos son una decisión de diseño: manda lo que se pide ahora y después lo visto.
No se han calibrado con usuarios.

## Peticiones por director

1. Del texto se extraen posibles nombres: lo que sigue a «de», «por» o «director», o
   dos palabras seguidas que no sean corrientes. Se buscan en TMDB (4 búsquedas como
   máximo) y solo se aceptan si coinciden el nombre o el apellido y la persona consta
   como directora, o si coincide el nombre completo y ha dirigido al menos cinco
   películas conocidas. Lo que no se confirma no aparece en «Hemos entendido».
2. **Suyas:** películas incluidas en las plataformas en las que consta como director;
   producir o escribir no cuenta. Basta con 10 votos.
3. **Cercanas a su estilo:** las que TMDB relaciona con sus tres películas más votadas
   y las que comparten sus dos géneros y su idioma más frecuentes. El «estilo» se
   limita a esos datos: no se analiza la puesta en escena.
4. Se muestran dos suyas y una cercana, cada una con su motivo. Si no hay ninguna suya
   disponible, se dice y se proponen cercanas (`DIRECTOR_SIN_DISPONIBLES`).

El posible nombre se envía a TMDB para buscarlo; el resto de la descripción, no.

## Ejemplo resuelto

Se pide «comedia romántica»; las tres últimas vistas son dramas. Sin azar, y con todas las candidatas
con nota 7 y 1.000 votos (media ponderada 6,83, es decir, 6,83 puntos).

| Candidata | Descripción | Afinidad | Relación | Valoración | Total |
|---|---:|---:|---:|---:|---:|
| 11: comedia y romance | 50 | 0 | 0 | 6,83 | **56,83** |
| 12: comedia y drama | 21,25 | 20 | 0 | 6,83 | **48,08** |
| 13: comedia, relacionada con dos vistas | 25 | 0 | 13,33 | 6,83 | **45,17** |
| 10: comedia | 25 | 0 | 0 | 6,83 | 31,83 |

Se muestran 11, 12 y 13, en ese orden. Es el primer caso de
`test/recomendador.test.js`.

## Contrato

`POST /api/recomendaciones` recibe `{ "descripcion": "…", "mostradas": [ids] }`
(`mostradas` es opcional, 60 como máximo, y no se guarda) y exige sesión y
`X-CineMatch: 1`. Devuelve `region`, `entendido`, `peliculas` (datos, `motivos` y
`plataformas`), `motivo` y `mensaje`. La descripción no se guarda ni se registra.

| `motivo` | Significado |
|---|---|
| `null` | Tres recomendaciones |
| `REPETIDAS` | Tres, con alguna ya mostrada |
| `DIRECTOR_SIN_DISPONIBLES` | Ninguna del director; solo cercanas |
| `POCAS_COINCIDENCIAS` / `SIN_COINCIDENCIAS` | Una o dos / ninguna |
| `SIN_PLATAFORMAS` / `SIN_RECIENTES` | Falta guardar plataformas o las tres películas |
| `DESCRIPCION_NO_RECONOCIDA` | No se ha entendido ninguna preferencia |

Errores: 400 `DESCRIPCION_INVALIDA` o `MOSTRADAS_INVALIDAS`, 401, 403, 502, 503 y 504, sin detalle interno.

## Límites conocidos

- Solo entiende las palabras del diccionario: no reconoce actores
  ni argumentos, y solo 19 países y 8 idiomas. No puede excluir un país.
- El nombre del director debe estar bien escrito, aunque valen mayúsculas y tildes de
  más o de menos. Con un apellido repetido se elige al primero que da TMDB.
- El país es el de producción según TMDB: incluye coproducciones.
- Géneros, relaciones y disponibilidad son los de TMDB y pueden contener errores.
- Se exploran las primeras páginas del catálogo y se comprueban 12 candidatas: «sin
  coincidencias» no demuestra que no exista ninguna.

## Ajuste tras la primera validación (29 de diciembre)

El alumno pidió «Drama español» y recibió *El ultimátum de Bourne*, *No se aceptan
devoluciones* y *Ser padre*; al repetir «drama» salían siempre las mismas. Causas: el
país se ignoraba, un género secundario puntuaba como uno principal y el orden era
fijo. Se corrigió con el país y el idioma, el foco, las ya mostradas y el azar acotado.

Después de validar pidió además poder buscar por director, con películas suyas y alguna
cercana a su estilo.

## Trazabilidad

| Tarea | Evidencia |
|---|---|
| T01 Reglas | Este documento |
| T02 y T06 Formulario y tarjetas | `Cliente/panel-recomendaciones.js`, `test/recientes-cliente.test.js` |
| T03 y T04 Candidatas, filtro y orden | `Servidor/recomendador.js`, `Servidor/interprete-descripcion.js`, `Servidor/directores.js` |
| T05 API | `Servidor/api.js`, `test/api-recomendaciones.test.js` |
| T07 y T08 Pocas coincidencias y pruebas | `test/recomendador.test.js`, `test/interprete-descripcion.test.js` |
