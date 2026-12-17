
export const rutasPorEntidad = {
    usuario: "usuarios",
    normativa: "normativa",
    dependencia: "dependencia",
    emisor: "emisores",
    palabraclave: "tag",
}

//aqui cambiar
export const tipoNormativaOptions = [
  { label: "Resolución", value: "5" },
  { label: "Convenio", value: "3" },
  { label: "Ordenanza", value: "1" },
  { label: "Otros", value: "7" }
];


export const RolOptions = [
  { label: "Administrador de Dependencia", value: "2" },
  { label: "Supervisor", value: "4" },
  { label: "SuperAdministrador", value: "1" },
];


export const opcionesPorCampoFijo = {
  tipo_normativa: tipoNormativaOptions,
    rol: RolOptions,
};


export function getRuta(entidad) {
  return rutasPorEntidad[entidad] || entidad;
}


export function getLabelFijo(campo, value) {
  const opciones = opcionesPorCampoFijo[campo];
  if (!opciones) return value;
  const match = opciones.find((opt) => String(opt.value) === String(value));
  return match ? match.label : value;
}

export function toAccionId(accion) {
  if (accion === null || accion === undefined) return null;
  const raw = String(accion).trim().toLowerCase();
  const map = new Map([
    ["1", 1], ["modifica", 1],
    ["2", 2], ["deroga", 2],
    ["3", 3], ["complementa", 3],
  ]);
  return map.get(raw) ?? null;
}

export function toAccionText(accion) {
  const map = { "1": "Modifica", "2": "Deroga", "3": "Complementa" };
  const key = String(accion);
  return map[key] || accion || "";
}

export function isChanged(original = {}, now = {}) {
  const aOrigId = toAccionId(original.accion);
  const aNowId  = toAccionId(now.accion);
  const cOrig = (original.comentario ?? "").trim();
  const cNow  = (now.comentario ?? "").trim();
  return aOrigId !== aNowId || cOrig !== cNow;
}

export function buildRelacionesNormativas(formData = {}) {
  const originales = formData._originalesNormativas || [];

  if (formData.cambia_normativa === "NO") {
    return originales.filter(o => o.id_relacion).map(o => ({ id_relacion: o.id_relacion, estado: "eliminar" }));
  }

  const porIdRelacion = new Map(originales.map(o => [o.id_relacion, o]));
  const altasYMods = (formData.normativas_modificadas || []).flatMap(n => {
    const accion = toAccionId(n.accion);
    if (!accion) return [];

    const comentario = n.comentario ?? "";
    const original = porIdRelacion.get(n.id_relacion);
    if (!original) return [{ id: n.id, accion, comentario, estado: "nueva" }];
    if (!isChanged(original, n)) return [];
    return [{ id_relacion: n.id_relacion, accion, comentario, estado: "modificar" }];
  });
  const bajas = formData.normativas_bajas || [];
  return [...altasYMods, ...bajas];
}

export function findLabelByValue(list = [], value) {
  const v = String(value);
  const match = list.find(o => String(o.value ?? o.id) === v);
  return match ? (match.label ?? match.nombre ?? v) : v;
}

export function findValueByLabel(list = [], label) {
  const l = String(label).trim().toLowerCase();
  const match = list.find(o => String(o.label ?? o.nombre ?? "").trim().toLowerCase() === l);
  return match ? String(match.value ?? match.id) : "";
}