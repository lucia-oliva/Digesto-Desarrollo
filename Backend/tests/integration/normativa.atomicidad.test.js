import { afterAll, beforeAll, beforeEach, describe, expect, test } from "@jest/globals";
import mysql from "mysql2/promise";
import request from "supertest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";
import config from "../../config.js";
import { generateAccessToken } from "../../utils/authToken.js";

const suite = process.env.CQ09_MARIADB_PORT ? describe : describe.skip;
suite("CQ-09 con MariaDB", () => {
  const schema = "cq09_" + randomUUID().replaceAll("-", "");
  const tables = ["normativa", "relacion", "tag", "tag_normativa", "auditoria_normativa"];
  const data = {
    numero: "42", anio: 2026, titulo: "Norma", resumen: "Resumen",
    fecha: "2026-02-03", dependencia: 1, emisor: 1, tipo_normativa: 1,
    estado: "despublicado", archivo: "", tags: ["compartida", "nueva"],
    normativas_modificadas: [{ id: 1, accion: 2, comentario: "modifica" }],
  };
  let observer, app, pool, dir, token;
  beforeAll(async () => {
    const options = { host: "127.0.0.1", port: Number(process.env.CQ09_MARIADB_PORT),
      socketPath: process.env.CQ09_MARIADB_SOCKET, user: "root", password: process.env.CQ09_MARIADB_PASSWORD || "" };
    observer = await mysql.createConnection(options);
    await observer.query("CREATE DATABASE " + schema);
    await observer.changeUser({ database: schema, ...options });
    Object.assign(config.db, options, { database: schema });
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "cq09-"));
    process.env.FILES_ROOT = dir;
    const dump = await fs.readFile(new URL("../../../db/bs_digesto.sql", import.meta.url), "utf8");
    for (const table of tables) {
      const start = dump.indexOf("CREATE TABLE `" + table + "`");
      const ddl = dump.slice(start, dump.indexOf(";", start));
      expect(ddl).toContain("ENGINE=InnoDB");
      await observer.query(ddl.replace("ENGINE=InnoDB", "ENGINE=MyISAM").replaceAll("utf8mb3", "utf8"));
    }
    const migration = await fs.readFile(new URL("../../../db/migrations/CQ-09-innodb.sql", import.meta.url), "utf8");
    for (const stmt of migration.split(";").filter(sql => sql.trim())) await observer.query(stmt);
    const [engines] = await observer.query(
      "SELECT ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA=?", [schema],
    );
    expect(engines.map(row => row.ENGINE)).toEqual(tables.map(() => "InnoDB"));
    await observer.query("CREATE TABLE fallo_observado (punto VARCHAR(64)) ENGINE=MyISAM");
    ({ default: app } = await import("../../app.js"));
    ({ pool } = await import("../../services/db.js"));
    token = generateAccessToken({ id: 7, roles: ["SuperAdministrador"], dependenciaId: 1 });
  });
  afterAll(async () => {
    await pool?.end();
    if (observer) {
      await observer.query("DROP DATABASE IF EXISTS " + schema);
      await observer.end();
    }
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    await observer.query("DROP TRIGGER IF EXISTS rechazar");
    for (const table of tables) await observer.query("TRUNCATE TABLE " + table);
    for (const file of await fs.readdir(dir)) await fs.unlink(path.join(dir, file));
    await observer.query("TRUNCATE TABLE fallo_observado");
    await observer.query(`INSERT INTO normativa
      (id,id_emisor,numero,fecha_alta,fecha_normativa,id_dependencia,id_tipo_normativa,
       resumen,estado,titulo,archivo,anio) VALUES
      (1,1,'9','2025-01-01','2025-01-02',1,1,'original','publicado','Anterior','original.pdf',2025)`);
    await observer.query("INSERT INTO relacion (normativa_original,normativa_complementaria,comentario,fecha,id_acciones) VALUES (1,1,'anterior','2025-01-02',1)");
    await fs.writeFile(path.join(dir, "original.pdf"), "%PDF-original");
    await observer.query("INSERT INTO tag (id,nombre) VALUES (1,'compartida')");
    await observer.query("INSERT INTO tag_normativa (id_normativa,id_tag) VALUES (1,1)");
  });
  const send = (method, route) => request(app)[method]("/api/normativa/" + route)
    .set("Authorization", "Bearer " + token);
  async function rejectInsert(table) {
    // En el alta, la etiqueta compartida se asocia antes de crear y asociar la nueva.
    const condition = table === "tag_normativa" ? "NEW.id_tag <> 1" : "TRUE";
    await observer.query("CREATE TRIGGER rechazar BEFORE INSERT ON " + table +
      " FOR EACH ROW BEGIN IF " + condition + " THEN INSERT INTO fallo_observado VALUES ('" + table + "'); SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CQ09'; END IF; END");
  }
  async function snapshot() {
    const rows = {};
    for (const table of tables) {
      [rows[table]] = await observer.query("SELECT * FROM " + table + " ORDER BY id");
    }
    return rows;
  }
  test("alta revierte al fallar la auditoría", async () => {
    const before = await snapshot();
    await rejectInsert("auditoria_normativa");
    const response = await send("post", "create").send(data);
    expect({ status: response.status, rows: await snapshot() }).toEqual({ status: 500, rows: before });
  });

  const pdf = Buffer.from("%PDF-1.4 nuevo");
  function withPdf(route, datos) {
    return send("post", route).field("datos", JSON.stringify(datos)).attach("file", pdf, "nuevo.pdf");
  }
  async function comprobarRollback(response, before, fallo) {
    const [hits] = await observer.query("SELECT punto FROM fallo_observado");
    expect(hits).toEqual([{ punto: fallo }]);
    expect(response.status).toBe(500);
    expect(await snapshot()).toEqual(before);
    expect(await fs.readdir(dir)).toEqual(["original.pdf"]);
    expect(await fs.readFile(path.join(dir, "original.pdf"), "utf8")).toBe("%PDF-original");
  }

  test.each(tables)("alta con PDF y fallo en %s", async table => {
    const before = await snapshot();
    await rejectInsert(table);
    await comprobarRollback(await withPdf("create", data), before, table);
  });

  const edit = { ...data, id: 1, tags: ["reemplazo"], titulo: "Otro",
    fecha_normativa: data.fecha, id_dependencia: 1, id_emisor: 1, id_tipo_normativa: 1,
    cambia_normativa: "SI",
    normativas_modificadas: [{ id: 1, accion: 2, comentario: "cambio", estado: "nueva" }],
  };
  test.each(["relacion", "auditoria_normativa"])("reemplazo falla en %s", async table => {
    const before = await snapshot();
    await rejectInsert(table);
    await comprobarRollback(await withPdf("edit", edit), before, table);
  });

  test.each([
    ["delete", "eliminar", "publicado"], ["post", "restaurar", "eliminada"],
    ["post", "publicar", "despublicado"],
  ])("%s %s revierte el estado", async (method, route, estado) => {
    await observer.query("UPDATE normativa SET estado=? WHERE id=1", [estado]);
    const before = await snapshot();
    await rejectInsert("auditoria_normativa");
    await comprobarRollback(await send(method, route + "/1"), before, "auditoria_normativa");
  });

  test("alta completa con PDF", async () => {
    const response = await withPdf("create", data);
    expect(response.status).toBe(201);
    const id = response.body.id;
    const rows = await snapshot();
    const norma = rows.normativa.find(row => row.id === id);
    expect(norma).toMatchObject({ numero: "42", titulo: "Norma", id_creador: 7 });
    expect(rows.relacion[1]).toMatchObject({ normativa_original: 1, normativa_complementaria: id, comentario: "modifica" });
    expect(rows.tag.map(row => row.nombre)).toEqual(data.tags);
    expect(rows.tag_normativa.filter(row => row.id_normativa === id).map(row => row.id_tag)).toEqual(rows.tag.map(row => row.id));
    expect(rows.auditoria_normativa).toEqual([expect.objectContaining({ id_usuario: 7, id_normativa: id, tipo: "alta" })]);
    expect(await fs.readFile(path.join(dir, norma.archivo))).toEqual(pdf);
    expect((await fs.readdir(dir)).sort()).toEqual([norma.archivo, "original.pdf"].sort());
  });

  test("el reemplazo confirmado retira el PDF anterior", async () => {
    expect((await withPdf("edit", edit)).status).toBe(200);
    const rows = await snapshot();
    const filename = rows.normativa[0].archivo;
    expect(await fs.readdir(dir)).toEqual([filename]);
    expect(await fs.readFile(path.join(dir, filename))).toEqual(pdf);
    expect(rows.auditoria_normativa[0].tipo).toBe("modificacion");
  });
});
