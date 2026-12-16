import fs from "node:fs/promises";
import path from "node:path";
import db from "./db.js";
import { FILES_ROOT } from "../config/files.js";

export async function guardarConArchivo(file, normativaId, guardar) {
  if (!file) return db.transaction(connection => guardar(connection, null));

  const filename = "normativa_" + file.filename;
  const destino = path.join(FILES_ROOT, filename);
  let anterior;
  let movido = false;
  let confirmado = false;
  try {
    const result = await db.transaction(async connection => {
      if (normativaId != null) {
        const row = await connection.queryOne(
          "SELECT archivo FROM normativa WHERE id = ? FOR UPDATE", [normativaId],
        );
        anterior = row?.archivo;
      }
      await fs.rename(file.path, destino);
      movido = true;
      return guardar(connection, filename);
    });
    confirmado = true;
    if (anterior && anterior !== filename && path.basename(anterior) === anterior) {
      try {
        const shared = await db.queryOne(
          "SELECT id FROM normativa WHERE archivo = ? LIMIT 1", [anterior],
        );
        if (!shared) await fs.unlink(path.join(FILES_ROOT, anterior));
      } catch (error) {
        if (error.code !== "ENOENT") console.error("No se pudo retirar el PDF anterior", error.code);
      }
    }
    return result;
  } finally {
    if (!confirmado) await fs.rm(movido ? destino : file.path, { force: true });
  }
}
