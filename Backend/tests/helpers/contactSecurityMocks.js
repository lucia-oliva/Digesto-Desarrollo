import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  jest,
} from "@jest/globals";

export const sendMail = jest.fn();

const createTransport = jest.fn(() => ({
  sendMail,
}));

export const unexpectedDb = jest.fn(async () => {
  throw new Error(
    "AUD-20 no deberia acceder a la base de datos"
  );
});

const db = {
  pool: {},
  query: unexpectedDb,
  queryOne: unexpectedDb,
  execute: unexpectedDb,
  transaction: unexpectedDb,
  closePool: jest.fn(async () => {}),
};

export const endpoint = "/api/contacto";

export const validPayload = Object.freeze({
  dependenciaId: "2",
  nombre: "Ana Pérez",
  email: "visitante@example.test",
  mensaje: "Consulta institucional",
  captchaToken: "test-captcha-token",
});

export let app;
export let captchaFetch;

let resetContactRateLimiter;
let originalEnv;

export function setupContactSecurityTests() {
  jest.unstable_mockModule("nodemailer", () => ({
    createTransport,
  }));

  jest.unstable_mockModule(
    "../../services/db.js",
    () => ({
      ...db,
      default: db,
    })
  );

  beforeAll(async () => {
    originalEnv = { ...process.env };

    Object.assign(process.env, {
      NODE_ENV: "test",
      MAIL_TEST_LOCAL: "false",
      MAIL_USER: "digesto@example.test",
      MAIL_PASS: "test-mail-password",
      CONTACT_RECIPIENT_EXACTAS:
        "exactas@example.test",
      TURNSTILE_SECRET_KEY:
        "test-turnstile-secret",
      TURNSTILE_EXPECTED_HOSTNAME: "localhost",
      CONTACT_RATE_LIMIT_WINDOW_MS: "60000",
      CONTACT_RATE_LIMIT_MAX: "3",
    });

    ({ default: app } = await import(
      "../../app.js"
    ));

    ({ resetContactRateLimiter } = await import(
      "../../Middleware/contactRateLimiter.js"
    ));
  });

  beforeEach(() => {
    resetContactRateLimiter();

    sendMail.mockReset().mockResolvedValue({
      messageId: "aud20-test",
    });

    captchaFetch = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValue({
        ok: true,
        json: async () => ({
          success: true,
          action: "contact",
          hostname: "localhost",
        }),
      });
  });

  afterEach(() => {
    resetContactRateLimiter();
    jest.restoreAllMocks();
  });

  afterAll(() => {
    if (originalEnv) {
      process.env = originalEnv;
    }
  });
}