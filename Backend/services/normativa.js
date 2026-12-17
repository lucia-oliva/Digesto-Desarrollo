import { guardarConArchivo } from "./normativaArchivo.js";
import db from "./db.js";
import tagService from "./tag.js";
import auditoriaService from "./auditoria.js";

function httpError(status, internalMessage) {
  const error = new Error(internalMessage);
  error.status = status;
  return error;
}

async function getNormativaCompletaById(id) {
  const normativaSql = `
    SELECT n.id, n.numero, n.anio, n.titulo, n.resumen, n.archivo,
           DATE_FORMAT(n.fecha_normativa, '%Y-%m-%d') AS fecha,
           d.nombre AS dependencia,
           e.nombre AS emisor,
           tn.id AS tipo_normativa,
           n.estado
    FROM normativa n
    JOIN dependencia d ON d.id = n.id_dependencia
    JOIN emisor e ON e.id = n.id_emisor
    JOIN tipo_normativa tn ON tn.id = n.id_tipo_normativa
    WHERE n.id = ?
  `;

  const normativa = await db.queryOne(normativaSql, [id]);

  if (!normativa) {
    throw httpError(404, `No se encontró la normativa con ID ${id}`);
  }

  const tagsSql = `
    SELECT t.nombre
    FROM tag t
    JOIN tag_normativa tn ON t.id = tn.id_tag
    WHERE tn.id_normativa = ?
  `;

  const tagRows = await db.query(tagsSql, [id]);
  const tags = tagRows.map((row) => row.nombre);

  const relacionesSql = `
    SELECT
      r.normativa_original AS id,
      r.id AS id_relacion,
      no.titulo AS titulo,
      r.comentario,
      a.nombre AS accion
    FROM relacion r
    JOIN normativa no ON no.id = r.normativa_original
    JOIN acciones_normativa a ON a.id = r.id_acciones
    WHERE r.normativa_complementaria = ?
  `;

  const normativas_modificadas = await db.query(relacionesSql, [id]);

  return {
    ...normativa,
    tags,
    normativas_modificadas,
  };
}

async function registrarAuditoria(evento, connection) {
  const result = await auditoriaService.crearRegistroAuditoria(evento, connection);
  if (!result.ok) throw new Error(result.message);
}

async function updateModificacion({ id_relacion, accion, comentario }, connection = db) {
  const result = await connection.execute(
    "UPDATE relacion SET id_acciones = ?, comentario = ? WHERE id = ?",
    [accion, comentario, id_relacion],
  );

  if (result.affectedRows === 0) {
    throw httpError(404, `No se encontró la relación con ID ${id_relacion}`);
  }

  return {
    message: `Relación ${id_relacion} actualizada`,
  };
}

async function eliminarRelacionesDeNormativa(normativaId, connection = db) {
  const exists = await connection.queryOne(
    "SELECT id FROM relacion WHERE normativa_complementaria = ? LIMIT 1",
    [normativaId],
  );

  if (!exists) {
    return {
      deleted: 0,
      message: "No hay relaciones para eliminar",
    };
  }

  const delRes = await connection.execute(
    "DELETE FROM relacion WHERE normativa_complementaria = ?",
    [normativaId],
  );

  return {
    deleted: delRes.affectedRows,
    message: `Eliminadas ${delRes.affectedRows} relaciones`,
  };
}

async function editNormativaModificada(
  normativas_modificadas,
  normativaId,
  fechaSubida,
  connection = db,
) {
  for (const mod of normativas_modificadas) {
    const { id, id_relacion, accion, comentario, estado } = mod;

    if (!estado) {
      throw httpError(
        400,
        "El campo 'estado' es obligatorio en cada modificación",
      );
    }

    switch (estado) {
      case "eliminar":
        if (!id_relacion) {
          throw httpError(400, "Falta 'id_relacion' para eliminar");
        }

        await deleteModificacion(id_relacion, connection);
        break;

      case "nueva":
        if (!id || !accion) {
          throw httpError(400, "Faltan 'id' o 'accion' para crear relación");
        }

        await registrarModificacion({
          id,
          accion,
          comentario,
          fechaSubida,
          normativaId,
        }, connection);
        break;

      case "modificar":
        if (!id_relacion || !accion) {
          throw httpError(
            400,
            "Faltan 'id_relacion' o 'accion' para modificar relación",
          );
        }

        await updateModificacion({
          id_relacion,
          accion,
          comentario,
        }, connection);
        break;

      default:
        throw httpError(400, `Estado de relación desconocido: ${estado}`);
    }
  }
}

async function edit(data, actorId, file) {
  return guardarConArchivo(file, data.id, async (connection, filename) => {
    const {
      id,
      id_emisor,
      titulo,
      numero,
      fecha_normativa,
      id_dependencia,
      id_tipo_normativa,
      resumen,
      estado,
      anio,
      cambia_normativa,
      tags,
      normativas_modificadas,
    } = data;

    const id_interdependencia = 0;

    const sqlUpdate = `
      UPDATE normativa
      SET numero = ?, anio = ?, titulo = ?, resumen = ?, fecha_normativa = ?,
          id_dependencia = ?, id_emisor = ?, id_tipo_normativa = ?, estado = ?,
          archivo = COALESCE(?, archivo), id_interdependencia = ?
      WHERE id = ?
    `;

    const upd = await connection.execute(sqlUpdate, [
      numero,
      anio,
      titulo,
      resumen,
      fecha_normativa,
      id_dependencia,
      id_emisor,
      id_tipo_normativa,
      estado,
      filename,
      id_interdependencia,
      id,
    ]);

    if (upd.affectedRows === 0) {
      throw httpError(404, `No se encontró la normativa con ID ${id}`);
    }

    await tagService.setTagsForNormativa(id, tags, connection);

    const fechaSubida = new Date().toISOString().split("T")[0];

    if (
      cambia_normativa === "SI" &&
      Array.isArray(normativas_modificadas) &&
      normativas_modificadas.length > 0
    ) {
      await editNormativaModificada(normativas_modificadas, id, fechaSubida, connection);
    } else if (cambia_normativa === "NO") {
      await eliminarRelacionesDeNormativa(id, connection);
    }

    await registrarAuditoria({
      id_normativa: id,
      actorId,
      tipo: "modificacion",
    }, connection);

    return {
      message: `Normativa ${id} editada correctamente`,
    };
  });
}

async function deleteModificacion(id, connection = db) {
  const result = await connection.execute("DELETE FROM relacion WHERE id = ?", [id]);

  if (result.affectedRows === 0) {
    throw httpError(404, `No se encontró la relación con ID ${id}`);
  }

  return {
    message: `Relación ${id} eliminada`,
  };
}

async function registrarModificacion({
  id,
  accion,
  comentario,
  fechaSubida,
  normativaId,
}, connection = db) {
  const result = await connection.execute(
    `
      INSERT INTO relacion (
        normativa_original,
        normativa_complementaria,
        comentario,
        fecha,
        id_acciones
      )
      VALUES (?, ?, ?, ?, ?)
    `,
    [id, normativaId, comentario, fechaSubida, accion],
  );

  if (result.affectedRows === 0) {
    throw httpError(400, "No se pudo registrar la modificación");
  }

  return {
    insertId: result.insertId,
    message: `Modificación registrada (${result.insertId})`,
  };
}

async function create(data, actorId, file) {
  return guardarConArchivo(file, null, async (connection, filename) => {
    const {
      numero,
      anio,
      titulo,
      resumen,
      fecha,
      dependencia,
      emisor,
      tipo_normativa,
      estado,
      tags,
      normativas_modificadas,
    } = data;

    const fechaSubida = new Date().toISOString().split("T")[0];

    const result = await connection.execute(
      `
        INSERT INTO normativa (
          numero,
          anio,
          titulo,
          resumen,
          fecha_normativa,
          id_dependencia,
          id_emisor,
          id_tipo_normativa,
          estado,
          archivo,
          fecha_alta,
          id_creador
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        numero,
        anio,
        titulo,
        resumen,
        fecha,
        dependencia,
        emisor,
        tipo_normativa,
        estado,
        filename ?? "",
        fechaSubida,
        actorId,
      ],
    );

    if (result.affectedRows === 0) {
      throw httpError(400, "No se pudo crear la normativa");
    }

    const normativaId = result.insertId;

    if (
      Array.isArray(normativas_modificadas) &&
      normativas_modificadas.length > 0
    ) {
      for (const mod of normativas_modificadas) {
        const { id, accion, comentario } = mod;

        if (id && accion) {
          await registrarModificacion({
            id,
            accion,
            comentario,
            fechaSubida,
            normativaId,
          }, connection);
        }
      }
    }

    await tagService.setTagsForNormativa(normativaId, tags, connection);

    await registrarAuditoria({
      id_normativa: normativaId,
      actorId,
      tipo: "alta",
    }, connection);

    return {
      id: normativaId,
      message: "Normativa creada correctamente",
    };
  });
}

async function eliminar(id, actorId, motivo = null) {
  return db.transaction(async (connection) => {
    const row = await connection.queryOne("SELECT estado FROM normativa WHERE id = ? FOR UPDATE", [
      id,
    ]);

    if (!row) {
      throw httpError(404, `Normativa ${id} no encontrada`);
    }

    if (row.estado === "eliminada") {
      return {
        message: "La normativa ya estaba eliminada",
      };
    }

    const result = await connection.execute(
      "UPDATE normativa SET estado = 'eliminada' WHERE id = ?",
      [id],
    );

    if (result.affectedRows === 0) {
      throw httpError(400, "No se pudo actualizar la normativa");
    }

    await registrarAuditoria({
      id_normativa: id,
      actorId,
      tipo: "baja",
    }, connection);

    return {
      message: "Normativa marcada como eliminada",
    };
  });
}

async function getAllYears() {
  return db.query("SELECT DISTINCT anio FROM normativa");
}

async function getEliminatedNormatives(dependenciaId = null) {
  let sql = `
    SELECT n.titulo, e.nombre AS emisor, n.numero,
           DATE_FORMAT(n.fecha_normativa, '%Y-%m-%d') AS fecha,
           tn.nombre AS tipo_normativa, n.visitas,
           d.nombre AS dependencia
    FROM normativa n
    JOIN emisor e ON n.id_emisor = e.id
    JOIN dependencia d ON d.id = n.id_dependencia
    JOIN tipo_normativa tn ON tn.id = n.id_tipo_normativa
    WHERE n.estado = 'eliminada'
  `;

  const params = [];

  if (dependenciaId != null) {
    sql += " AND n.id_dependencia = ?";
    params.push(dependenciaId);
  }

  return db.query(sql, params);
}

async function searchById(id) {
  const sql = `
    SELECT
      n.titulo,
      CONCAT(n.numero, '/', n.anio) AS numero,
      n.archivo,
      n.resumen,
      DATE_FORMAT(n.fecha_normativa, '%d-%m-%Y') AS fecha,
      e.nombre AS emisor,
      d.nombre AS dependencia,
      tn.nombre AS tipo_normativa
    FROM normativa n
    JOIN emisor e ON n.id_emisor = e.id
    JOIN dependencia d ON d.id = n.id_dependencia
    JOIN tipo_normativa tn ON tn.id = n.id_tipo_normativa
    WHERE n.id = ?
  `;

  const row = await db.queryOne(sql, [id]);

  if (!row) {
    throw httpError(404, `No se encontró la normativa con ID ${id}`);
  }

  return row;
}

function escapeRegex(texto) {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildResumenTagsCondition(resumen) {
  if (!resumen || !resumen.trim()) {
    return { sql: "", params: [] };
  }

  const textoCompleto = resumen.trim();

  const tagsSeparados = textoCompleto.includes(",")
    ? textoCompleto
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
    : [textoCompleto];

  const tagsConditions = tagsSeparados.map(
    () => `
      EXISTS (
        SELECT 1
        FROM tag_normativa tn3
        JOIN tag t3 ON t3.id = tn3.id_tag
        WHERE tn3.id_normativa = n.id
          AND t3.nombre = ?
      )
    `,
  );

  const resumenRegex = `[[:<:]]${escapeRegex(textoCompleto)}[[:>:]]`;

  const sql = `
    AND (
      n.resumen REGEXP ?
      OR (${tagsConditions.join(" OR ")})
    )
  `;

  const params = [resumenRegex, ...tagsSeparados];

  return { sql, params };
}

async function searchNormativaByParameters(
  numero,
  dependencia,
  emisor,
  documento,
  anio,
  limite = null,
  offset = null,
  fechaOrder,
  visitasOrder,
  resumen,
) {
  let sql = `
    SELECT
      n.id,
      n.resumen,
      n.archivo,
      n.anio,
      n.titulo,
      n.visitas,
      e.nombre AS emisor,
      n.numero,
      DATE_FORMAT(n.fecha_normativa, '%Y-%m-%d') AS fecha,
      tn.nombre AS tipo_normativa,
      d.nombre AS dependencia,
      COUNT(*) OVER() AS total
    FROM normativa n
    JOIN emisor e ON n.id_emisor = e.id
    JOIN dependencia d ON d.id = n.id_dependencia
    JOIN tipo_normativa tn ON tn.id = n.id_tipo_normativa
    WHERE 1 = 1
      AND n.estado = 'publicado'
  `;

  const params = [];

  if (numero) {
    sql += " AND n.numero = ?";
    params.push(numero);
  }

  if (dependencia) {
    sql += " AND n.id_dependencia = ?";
    params.push(dependencia);
  }

  if (emisor) {
    sql += " AND n.id_emisor = ?";
    params.push(emisor);
  }

  if (documento) {
    sql += " AND n.id_tipo_normativa = ?";
    params.push(documento);
  }

  if (anio) {
    sql += " AND n.anio = ?";
    params.push(anio);
  }

  const resumenFilter = buildResumenTagsCondition(resumen);

  sql += resumenFilter.sql;
  params.push(...resumenFilter.params);

  sql += " GROUP BY n.id";

  const clauses = [];

  const normDir = (direction) =>
    String(direction).toUpperCase() === "ASC" ? "ASC" : "DESC";

  if (fechaOrder) {
    clauses.push(`n.fecha_normativa ${normDir(fechaOrder)}`);
  }

  if (visitasOrder) {
    clauses.push(`n.visitas ${normDir(visitasOrder)}`);
  }

  if (clauses.length === 0) {
    sql +=
      " ORDER BY n.fecha_normativa ASC, CAST(n.numero AS UNSIGNED) ASC, n.id ASC";
  } else {
    if (!fechaOrder && visitasOrder) {
      clauses.push("n.fecha_normativa ASC");
    }

    clauses.push("CAST(n.numero AS UNSIGNED) ASC");
    clauses.push("n.id ASC");

    sql += " ORDER BY " + clauses.join(", ");
  }

  if (limite !== null && offset !== null) {
    sql += " LIMIT ? OFFSET ?";
    params.push(Number(limite) || 10, Number(offset) || 0);
  }

  const rows = await db.query(sql, params);
  const totalResults = rows?.length > 0 ? rows[0].total : 0;

  return {
    data: rows || [],
    totalResults,
  };
}

async function searchNormativaEliminadaByParameters(
  numero,
  dependencia,
  emisor,
  documento,
  anio,
  limite = null,
  offset = null,
  fechaOrder,
  visitasOrder,
  resumen,
) {
  let sql = `
    SELECT
      n.id,
      n.resumen,
      n.archivo,
      n.anio,
      n.titulo,
      n.visitas,
      e.nombre AS emisor,
      n.numero,
      DATE_FORMAT(n.fecha_normativa, '%Y-%m-%d') AS fecha,
      tn.nombre AS tipo_normativa,
      d.nombre AS dependencia,
      COUNT(*) OVER() AS total
    FROM normativa n
    JOIN emisor e ON n.id_emisor = e.id
    JOIN dependencia d ON d.id = n.id_dependencia
    JOIN tipo_normativa tn ON tn.id = n.id_tipo_normativa
    WHERE n.estado = 'eliminada'
  `;

  const params = [];

  if (numero) {
    sql += " AND n.numero = ?";
    params.push(numero);
  }

  if (dependencia) {
    sql += " AND n.id_dependencia = ?";
    params.push(dependencia);
  }

  if (emisor) {
    sql += " AND n.id_emisor = ?";
    params.push(emisor);
  }

  if (documento) {
    sql += " AND n.id_tipo_normativa = ?";
    params.push(documento);
  }

  if (anio) {
    sql += " AND n.anio = ?";
    params.push(anio);
  }

  const resumenFilter = buildResumenTagsCondition(resumen);

  sql += resumenFilter.sql;
  params.push(...resumenFilter.params);

  sql += " GROUP BY n.id";

  const clauses = [];

  const normDir = (direction) =>
    String(direction).toUpperCase() === "ASC" ? "ASC" : "DESC";

  if (fechaOrder) {
    clauses.push(`n.fecha_normativa ${normDir(fechaOrder)}`);
  }

  if (visitasOrder) {
    clauses.push(`n.visitas ${normDir(visitasOrder)}`);
  }

  if (clauses.length === 0) {
    sql +=
      " ORDER BY n.fecha_normativa ASC, CAST(n.numero AS UNSIGNED) ASC, n.id ASC";
  } else {
    if (!fechaOrder && visitasOrder) {
      clauses.push("n.fecha_normativa ASC");
    }

    clauses.push("CAST(n.numero AS UNSIGNED) ASC");
    clauses.push("n.id ASC");

    sql += " ORDER BY " + clauses.join(", ");
  }

  if (limite !== null && offset !== null) {
    sql += " LIMIT ? OFFSET ?";
    params.push(Number(limite) || 10, Number(offset) || 0);
  }

  const rows = await db.query(sql, params);
  const totalResults = rows?.length > 0 ? rows[0].total : 0;

  return {
    data: rows || [],
    totalResults,
  };
}

async function getMostPopularNormatives() {
  const sql = `
    SELECT
      n.titulo,
      n.resumen,
      n.id,
      e.nombre AS emisor,
      n.numero,
      DATE_FORMAT(n.fecha_normativa, '%Y-%m-%d') AS fecha,
      tn.nombre AS tipo_normativa,
      n.visitas,
      d.nombre AS dependencia,
      COUNT(*) AS total_busqueda
    FROM normativa n
    JOIN emisor e ON n.id_emisor = e.id
    JOIN dependencia d ON d.id = n.id_dependencia
    JOIN tipo_normativa tn ON tn.id = n.id_tipo_normativa
    WHERE n.estado = 'publicado'
    GROUP BY
      n.id,
      n.titulo,
      e.nombre,
      n.numero,
      n.fecha_normativa,
      tn.nombre,
      n.visitas
    ORDER BY n.visitas DESC
    LIMIT 10
  `;

  return db.query(sql);
}

async function restaurar(id, actorId) {
  return db.transaction(async (connection) => {
    const row = await connection.queryOne("SELECT estado FROM normativa WHERE id = ? FOR UPDATE", [
      id,
    ]);

    if (!row) {
      throw httpError(404, `Normativa ${id} no encontrada`);
    }

    if (row.estado !== "eliminada") {
      throw httpError(400, "Solo se pueden restaurar normativas eliminadas");
    }

    const result = await connection.execute(
      "UPDATE normativa SET estado = 'despublicado' WHERE id = ?",
      [id],
    );

    if (result.affectedRows === 0) {
      throw httpError(400, "No se pudo restaurar la normativa");
    }

    await registrarAuditoria({
      id_normativa: id,
      actorId,
      tipo: "restauracion",
    }, connection);

    return {
      message: "Normativa restaurada a 'despublicada'",
    };
  });
}

async function publicar(id, actorId) {
  return db.transaction(async (connection) => {
    const row = await connection.queryOne("SELECT estado FROM normativa WHERE id = ? FOR UPDATE", [
      id,
    ]);

    if (!row) {
      throw httpError(404, `Normativa ${id} no encontrada`);
    }

    if (row.estado !== "despublicado") {
      throw httpError(400, "Solo se pueden publicar normativas despublicadas");
    }

    const result = await connection.execute(
      "UPDATE normativa SET estado = 'publicado' WHERE id = ?",
      [id],
    );

    if (result.affectedRows === 0) {
      throw httpError(400, "No se pudo publicar la normativa");
    }

    await registrarAuditoria({
      id_normativa: id,
      actorId,
      tipo: "re-publicacion",
    }, connection);

    return {
      message: "Normativa publicada correctamente",
    };
  });
}

async function searchNormativaDespublicadasByParameters(
  numero,
  dependencia,
  emisor,
  documento,
  anio,
  limite = null,
  offset = null,
  fechaOrder,
  visitasOrder,
  resumen,
) {
  let sql = `
    SELECT
      n.id,
      n.resumen,
      n.archivo,
      n.anio,
      n.titulo,
      n.visitas,
      e.nombre AS emisor,
      n.numero,
      DATE_FORMAT(n.fecha_normativa, '%Y-%m-%d') AS fecha,
      tn.nombre AS tipo_normativa,
      d.nombre AS dependencia,
      COUNT(*) OVER() AS total
    FROM normativa n
    JOIN emisor e ON n.id_emisor = e.id
    JOIN dependencia d ON d.id = n.id_dependencia
    JOIN tipo_normativa tn ON tn.id = n.id_tipo_normativa
    WHERE n.estado = 'despublicado'
  `;

  const params = [];

  if (numero) {
    sql += " AND n.numero = ?";
    params.push(numero);
  }

  if (dependencia) {
    sql += " AND n.id_dependencia = ?";
    params.push(dependencia);
  }

  if (emisor) {
    sql += " AND n.id_emisor = ?";
    params.push(emisor);
  }

  if (documento) {
    sql += " AND n.id_tipo_normativa = ?";
    params.push(documento);
  }

  if (anio) {
    sql += " AND n.anio = ?";
    params.push(anio);
  }

  const resumenFilter = buildResumenTagsCondition(resumen);

  sql += resumenFilter.sql;
  params.push(...resumenFilter.params);

  sql += " GROUP BY n.id";

  const clauses = [];

  const normDir = (direction) =>
    String(direction).toUpperCase() === "ASC" ? "ASC" : "DESC";

  if (fechaOrder) {
    clauses.push(`n.fecha_normativa ${normDir(fechaOrder)}`);
  }

  if (visitasOrder) {
    clauses.push(`n.visitas ${normDir(visitasOrder)}`);
  }

  if (clauses.length === 0) {
    sql +=
      " ORDER BY n.fecha_normativa ASC, CAST(n.numero AS UNSIGNED) ASC, n.id ASC";
  } else {
    if (!fechaOrder && visitasOrder) {
      clauses.push("n.fecha_normativa ASC");
    }

    clauses.push("CAST(n.numero AS UNSIGNED) ASC");
    clauses.push("n.id ASC");

    sql += " ORDER BY " + clauses.join(", ");
  }

  if (limite !== null && offset !== null) {
    sql += " LIMIT ? OFFSET ?";
    params.push(Number(limite) || 10, Number(offset) || 0);
  }

  const rows = await db.query(sql, params);
  const totalResults = rows?.length > 0 ? rows[0].total : 0;

  return {
    data: rows || [],
    totalResults,
  };
}

async function getNormativaAccessContext(id) {
  const row = await db.queryOne(
    `
      SELECT
        estado,
        id_dependencia AS dependenciaId
      FROM normativa
      WHERE id = ?
    `,
    [id],
  );

  if (!row) {
    throw httpError(404, `No se encontró la normativa con ID ${id}`);
  }

  return {
    ...row,
    resourceType: "normativa",
  };
}

async function getNormativaDependencyById(id) {
  const resource = await getNormativaAccessContext(id);
  return resource.dependenciaId;
}

export default {
  getAllYears,
  searchNormativaByParameters,
  getMostPopularNormatives,
  searchById,
  getEliminatedNormatives,
  eliminar,
  create,
  edit,
  searchNormativaDespublicadasByParameters,
  deleteModificacion,
  updateModificacion,
  registrarModificacion,
  editNormativaModificada,
  eliminarRelacionesDeNormativa,
  getNormativaCompletaById,
  searchNormativaEliminadaByParameters,
  restaurar,
  publicar,
  getNormativaDependencyById,
  getNormativaAccessContext,
};
