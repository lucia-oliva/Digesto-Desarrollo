import { afterAll, beforeAll, beforeEach, describe, expect, test } from "@jest/globals";
import mysql from "mysql2/promise";
import request from "supertest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";
import config from "../../config.js";
import { buildRelacionesNormativas } from "../../../Digesto/src/pages/admin/Carga/config/mapeo.js";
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
    await observer.query("CREATE TABLE tipo_normativa (id INT PRIMARY KEY, nombre VARCHAR(100))");
    await observer.query("INSERT INTO tipo_normativa VALUES (1,'Ordenanza')");
    const migration = await fs.readFile(new URL("../../../db/migrations/CQ-09-innodb.sql", import.meta.url), "utf8");
    for (const stmt of migration.split(";").filter(sql => sql.trim())) await observer.query(stmt);
    const [engines] = await observer.query(
      "SELECT ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA=? AND TABLE_NAME IN (?)", [schema, tables],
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
    ["delete", "eliminar", "publicado", "eliminada", "baja"],
    ["post", "restaurar", "eliminada", "despublicado", "restauracion"],
    ["post", "publicar", "despublicado", "publicado", "re-publicacion"],
  ])("%s %s revierte el estado", async (method, route, estado, destino, evento) => {
    await observer.query("UPDATE normativa SET estado=? WHERE id=1", [estado]);
    const before = await snapshot();
    await rejectInsert("auditoria_normativa");
    await comprobarRollback(await send(method, route + "/1"), before, "auditoria_normativa");
    await observer.query("DROP TRIGGER rechazar");
    await send(method, route + "/1").expect(200);
    const final = await snapshot();
    expect(final.normativa[0].estado).toBe(destino);
    expect(final.auditoria_normativa).toEqual([expect.objectContaining({
      id_normativa: 1, tipo: evento, id_usuario: 7,
    })]);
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

  test("cada vínculo conserva su comentario en ambas fichas después de editar", async () => {
    const acciones = [
      { id: 1, accion: 1, comentario: "Modifica el artículo 2" },
      { id: 1, accion: 3, comentario: "Complementa el anexo" },
    ];
    const alta = await withPdf("create", {
      ...data, estado: "publicado", normativas_modificadas: acciones,
    });
    expect(alta.status).toBe(201);
    const id = alta.body.id;
    const [links] = await observer.query(
      "SELECT id, id_acciones, comentario FROM relacion WHERE normativa_complementaria=? ORDER BY id", [id],
    );
    expect(links.map(row => row.comentario)).toEqual(acciones.map(a => a.comentario));
    const comentario = "Anexo actualizado";
    const originales = links.map(row => ({
      id: 1, id_relacion: row.id, accion: row.id_acciones, comentario: row.comentario,
    }));
    const cambios = buildRelacionesNormativas({
      cambia_normativa: "SI", _originalesNormativas: originales,
      normativas_modificadas: [originales[0], { ...originales[1], comentario }],
    });
    expect(cambios).toEqual([{ id_relacion: links[1].id, accion: 3, comentario, estado: "modificar" }]);
    const edicion = await send("post", "edit").send({
      ...edit, id, estado: "publicado",
      normativas_modificadas: cambios,
    });
    expect(edicion.status).toBe(200);
    const esperados = [acciones[0].comentario, comentario];
    const [finales] = await observer.query(
      "SELECT comentario FROM relacion WHERE normativa_complementaria=? ORDER BY id", [id],
    );
    expect(finales.map(row => row.comentario)).toEqual(esperados);
    for (const ruta of ["1", "complementaria/" + id]) {
      const ficha = await request(app).get("/api/relaciones/" + ruta);
      expect(ficha.status).toBe(200);
      const visibles = ficha.body.data.filter(row => row.normativa_complementaria === id);
      expect(visibles.sort((a,b) => a.id - b.id).map(row => row.comentario)).toEqual(esperados);
    }
    await observer.query("UPDATE normativa SET estado='despublicado' WHERE id=?", [id]);
    const fichaPublica = await request(app).get("/api/relaciones/1").expect(200);
    expect(fichaPublica.body.data.filter(row => row.normativa_complementaria === id)
      .map(row => row.comentario)).toEqual([null, null]);
    const fichaAdmin = await request(app).get("/api/relaciones/1")
      .set("Authorization", "Bearer " + token).expect(200);
    expect(fichaAdmin.body.data.find(row => row.id === links[1].id).comentario).toBe(comentario);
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
