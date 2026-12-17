import express from "express";
import normativaDB from "../services/normativa.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import {
  authenticateToken,
  optionalAuthenticateToken,
} from "../Middleware/authMiddleware.js";
import { authorizePolicy } from "../Middleware/rbacMiddleware.js";
import { POLICIES } from "../security/policies.js";
import { ROLES } from "../security/roles.js";
import { getAuthorizedDependency } from "../security/accessScope.js";
import {
  validateRequiredFields,
} from "../utils/requestValidation.js";

import {
  pdfHandler, handleUploadError, cleanupTempFileOnError, validatePdfContent,
} from "../Middleware/fileMiddleware.js";

const router = express.Router();

const upload = pdfHandler.single("file");
const parseNormativa = [
  (req, res, next) => req.is("multipart/form-data") ? upload(req, res, next) : next(),
  handleUploadError,
  cleanupTempFileOnError,
  validatePdfContent,
  (req, res, next) => {
    if (!req.is("multipart/form-data")) return next();
    try {
      req.body = JSON.parse(req.body.datos);
      return next();
    } catch {
      return res.status(400).json({ ok: false, msg: "Datos de normativa inv\u00e1lidos" });
    }
  },
];

function getPagination(req, defaultLimit = 10) {
  let { page, limite } = req.query;
  const p = parseInt(page, 10) || 1;
  const l = parseInt(limite, 10) || defaultLimit;
  const offset = (p - 1) * l;
  return { page: p, limite: l, offset };
}

const NORMATIVA_CREATE_REQUIRED_FIELDS = [
  { key: "numero", label: "número" },
  { key: "anio", label: "año" },
  { key: "titulo", label: "título" },
  { key: "resumen", label: "resumen" },
  { key: "fecha", label: "fecha" },
  { key: "dependencia", label: "dependencia" },
  { key: "emisor", label: "emisor" },
  { key: "tipo_normativa", label: "tipo de normativa" },
  { key: "estado", label: "estado" },
  { key: "tags", label: "tags" },
];

const NORMATIVA_EDIT_REQUIRED_FIELDS = [
  { key: "id", label: "id" },
  { key: "numero", label: "número" },
  { key: "anio", label: "año" },
  { key: "titulo", label: "título" },
  { key: "resumen", label: "resumen" },
  { key: "fecha_normativa", label: "fecha" },
  { key: "id_dependencia", label: "dependencia" },
  { key: "id_emisor", label: "emisor" },
  { key: "id_tipo_normativa", label: "tipo de normativa" },
  { key: "estado", label: "estado" },
  { key: "tags", label: "tags" },
];

router.get(
  "/datos/:id",

  optionalAuthenticateToken,

  authorizePolicy(POLICIES.PUBLIC_PUBLISHED, {
    getResourceAccessContext: (req) =>
      normativaDB.getNormativaAccessContext(req.params.id),
  }),

  asyncHandler(async (req, res) => {
    const { id } = req.params;

    const data = await normativaDB.getNormativaCompletaById(id);

    res.json(data);
  }),
);

router.post(
  "/edit",
  authenticateToken,
  ...parseNormativa,
  validateRequiredFields(NORMATIVA_EDIT_REQUIRED_FIELDS),
  authorizePolicy(POLICIES.NORM_ADMIN, {
    getResourceDependencyId: (req) =>
      normativaDB.getNormativaDependencyById(req.body.id),

    getTargetDependencyId: (req) => req.body.id_dependencia,
  }),
  asyncHandler(async (req, res) => {
    const result = await normativaDB.edit(req.body, req.user.sub, req.file);

    res.status(200).json({
      ok: true,
      ...result,
    });
  }),
);

router.post(
  "/create",
  authenticateToken,
  ...parseNormativa,
  validateRequiredFields(NORMATIVA_CREATE_REQUIRED_FIELDS),
  authorizePolicy(POLICIES.NORM_ADMIN, {
    getTargetDependencyId: (req) => req.body.dependencia,
  }),
  asyncHandler(async (req, res) => {
    const result = await normativaDB.create(req.body, req.user.sub, req.file);

    res.status(201).json({
      ok: true,
      ...result,
    });
  }),
);

router.get(
  "/traer/:id",
  authenticateToken,
  authorizePolicy(POLICIES.NORM_ADMIN, {
    getResourceDependencyId: (req) =>
      normativaDB.getNormativaDependencyById(req.params.id),
  }),
  asyncHandler(async (req, res) => {
    const row = await normativaDB.searchById(req.params.id);

    res.json({ data: row });
  }),
);

router.delete(
  "/eliminar/:id",
  authenticateToken,
  authorizePolicy(POLICIES.NORM_ADMIN, {
    getResourceDependencyId: (req) =>
      normativaDB.getNormativaDependencyById(req.params.id),
  }),
  asyncHandler(async (req, res) => {
    const result = await normativaDB.eliminar(req.params.id, req.user.sub);

    res.status(200).json({
      ok: true,
      ...result,
    });
  }),
);

router.post(
  "/search",
  asyncHandler(async (req, res) => {
    const {
      numero,
      emisor,
      documento,
      anio,
      fechaOrder,
      visitasOrder,
      resumen,
    } = req.body;
    const dependencia = req.query.dependencia ?? req.body.dependencia ?? null;
    const { limite, offset } = getPagination(req, 10);

    const { data, totalResults } =
      await normativaDB.searchNormativaByParameters(
        numero,
        dependencia,
        emisor,
        documento,
        anio,
        limite,
        offset,
        fechaOrder,
        visitasOrder,
        resumen,
      );

    res.status(200).json({ ok: true, data: data || [], totalResults });
  }),
);

router.post(
  "/searchEliminadas",
  authenticateToken,
  authorizePolicy(POLICIES.NORM_ADMIN, {
    getTargetDependencyId: (req) => req.user.dependenciaId,
  }),
  asyncHandler(async (req, res) => {
    const {
      numero,
      emisor,
      documento,
      anio,
      fechaOrder,
      visitasOrder,
      resumen,
    } = req.body;
    const dependencia = getAuthorizedDependency(req);
    const { limite, offset } = getPagination(req, 10);

    const { data, totalResults } =
      await normativaDB.searchNormativaEliminadaByParameters(
        numero,
        dependencia,
        emisor,
        documento,
        anio,
        limite,
        offset,
        fechaOrder,
        visitasOrder,
        resumen,
      );

    res.status(200).json({ ok: true, data: data || [], totalResults });
  }),
);

router.post(
  "/searchDespublicadas",
  authenticateToken,
  authorizePolicy(POLICIES.NORM_ADMIN, {
    getTargetDependencyId: (req) => req.user.dependenciaId,
  }),
  asyncHandler(async (req, res) => {
    const {
      numero,
      emisor,
      documento,
      anio,
      fechaOrder,
      visitasOrder,
      resumen,
    } = req.body;
    const dependencia = getAuthorizedDependency(req);
    const { limite, offset } = getPagination(req, 10);

    const { data, totalResults } =
      await normativaDB.searchNormativaDespublicadasByParameters(
        numero,
        dependencia,
        emisor,
        documento,
        anio,
        limite,
        offset,
        fechaOrder,
        visitasOrder,
        resumen,
      );

    res.status(200).json({ ok: true, data: data || [], totalResults });
  }),
);

router.post(
  "/publicar/:id",
  authenticateToken,
  authorizePolicy(POLICIES.PUBLISH_NORM, {
    getResourceDependencyId: (req) =>
      normativaDB.getNormativaDependencyById(req.params.id),
  }),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const result = await normativaDB.publicar(id, req.user.sub);

    res.status(200).json({
      ok: true,
      ...result,
    });
  }),
);

router.get(
  "/yearNormativa",
  asyncHandler(async (_req, res) => {
    const years = await normativaDB.getAllYears();
    res.json({ data: years || [] });
  }),
);

router.get(
  "/deleted",
  authenticateToken,
  authorizePolicy(POLICIES.NORM_ADMIN, {
    getTargetDependencyId: (req) => req.user.dependenciaId,
  }),
  asyncHandler(async (req, res) => {
    const isSuperAdmin = req.user.roles.includes(ROLES.SUPER_ADMIN);

    const dependenciaId = isSuperAdmin ? null : req.user.dependenciaId;

    const rows = await normativaDB.getEliminatedNormatives(dependenciaId);

    res.json({
      ok: true,
      data: rows || [],
    });
  }),
);

router.get(
  "/mas-buscadas",
  asyncHandler(async (_req, res) => {
    const rows = await normativaDB.getMostPopularNormatives();
    res.status(200).json(rows);
  }),
);

router.post(
  "/restaurar/:id",
  authenticateToken,
  authorizePolicy(POLICIES.NORM_ADMIN, {
    getResourceDependencyId: (req) =>
      normativaDB.getNormativaDependencyById(req.params.id),
  }),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const result = await normativaDB.restaurar(id, req.user.sub);

    res.status(200).json({
      ok: true,
      ...result,
    });
  }),
);

export default router;
