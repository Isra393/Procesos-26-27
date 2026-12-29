import test from "node:test";
import assert from "node:assert/strict";
import { interpretarDescripcion } from "../Servidor/interprete-descripcion.js";

const leer = texto => interpretarDescripcion(texto, { anioActual: 2026 });
const casos = [
  ["Una COMEDIA romántica", { generos: [35, 10749] }],
  ["ciencia-ficción con robots", { generos: [878] }],
  ["algo para reír, sin terror ni drama", { generos: [35], excluidos: [27, 18] }],
  ["no quiero nada de miedo, pero sí suspense", { generos: [53], excluidos: [27] }],
  ["nada de guerra. Una aventura", { generos: [12], excluidos: [10752] }],
  ["acción sin acción", { excluidos: [28] }],
  ["una historia de amor", { generos: [10749] }],
  ["suspense de menos de 2 horas", { generos: [53], duracionMaxima: 120 }],
  ["como mucho 90 minutos", { duracionMaxima: 90 }],
  ["máximo una hora y media", { duracionMaxima: 90 }],
  ["que no sea muy larga", { duracionMaxima: 100 }],
  ["terror de los años 80", { generos: [27], periodo: { desde: 1980, hasta: 1989 } }],
  ["drama español de los 90", { generos: [18], paises: ["ES"], periodo: { desde: 1990, hasta: 1999 } }],
  ["comedia de los años ochenta", { generos: [35], periodo: { desde: 1980, hasta: 1989 } }],
  ["acción de los años 2000", { generos: [28], periodo: { desde: 2000, hasta: 2009 } }],
  ["terror que no pase de los 90 minutos", { generos: [27] }],
  ["un clásico", { periodo: { desde: null, hasta: 1979 } }],
  ["Drama español", { generos: [18], paises: ["ES"] }],
  ["cine francés o italiano", { paises: ["FR", "IT"] }],
  ["comedia en español", { generos: [35], idiomas: ["es"] }],
  ["thriller de Estados Unidos", { generos: [53], paises: ["US"] }],
  ["drama que no sea americano", { generos: [18] }],
  ["drama reciente", { generos: [18], periodo: { desde: 2021, hasta: null } }]
];

for (const [texto, esperado] of casos) {
  test(`descripción: «${texto}»`, () => {
    const { reconocida, personas, ...criterios } = leer(texto);
    assert.equal(reconocida, true);
    assert.deepEqual(criterios, { generos: [], excluidos: [], paises: [], idiomas: [], duracionMaxima: null, periodo: null, ...esperado });
  });
}

for (const [texto, esperado] of [
  ["quiero pelis de Rodrigo Sorogoyen y que me salgan las suyas", ["rodrigo sorogoyen"]],
  ["Rodrigo Sorogoyen", ["rodrigo sorogoyen"]], ["sorogoyen", ["sorogoyen"]], ["coches rápidos", ["coches rapidos"]], ["algo de Almodóvar o Amenábar", ["almodovar", "amenabar"]],
  ["drama de Guillermo del Toro, reciente", ["guillermo del toro"]], ["una de Álex de la Iglesia", ["alex de la iglesia"]],
  ["dirigida por Nolan de menos de 2 horas", ["nolan"]], ["suspense que no sea de Hitchcock", []],
  ["comedia de los años 80 sin terror", []], ["drama español de los noventa", []], ["algo bueno para esta noche", []]
]) {
  test(`posibles directores: «${texto}»`, () => assert.deepEqual(leer(texto).personas.map(p => p.texto), esperado));
}

test("descripción: lo que no se reconoce no se interpreta", () => {
  for (const texto of ["algo bueno", "asdf 1234", "¿?", "sorpréndeme", "cine indie", "nada español"]) {
    assert.equal(leer(texto).reconocida, false);
  }
});
