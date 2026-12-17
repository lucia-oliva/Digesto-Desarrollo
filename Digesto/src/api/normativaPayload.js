export function normativaPayload(entidad, datos, archivo) {
  if (entidad !== "normativa" || !(archivo instanceof File)) return datos;
  const form = new FormData();
  form.append("datos", JSON.stringify(datos));
  form.append("file", archivo);
  return form;
}
