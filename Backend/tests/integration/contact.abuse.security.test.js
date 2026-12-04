import request from "supertest";

import {
  describe,
  expect,
  jest,
  test,
} from "@jest/globals";

import {
  app,
  captchaFetch,
  endpoint,
  sendMail,
  unexpectedDb,
  validPayload,
  setupContactSecurityTests,
} from "../helpers/contactSecurityMocks.js";

setupContactSecurityTests();

describe("AUD-20 - Validacion del token CAPTCHA", () => {
  test.each([
    ["ausente", undefined],
    ["vacio", ""],
    ["demasiado largo", "A".repeat(2049)],
  ])(
    "rechaza un token CAPTCHA %s",
    async (_description, captchaToken) => {
      const response = await request(app)
        .post(endpoint)
        .send({
          ...validPayload,
          captchaToken,
        });

      expect(response.status).toBe(422);

      expect(response.body.msg).toBe(
        "Debe completar la verificación anti-bot."
      );

      expect(sendMail).not.toHaveBeenCalled();
      expect(captchaFetch).not.toHaveBeenCalled();
      expect(unexpectedDb).not.toHaveBeenCalled();
    }
  );
});

describe("AUD-20 - Verificacion de Turnstile", () => {
  test.each([
    [
      "token rechazado",
      {
        success: false,
        action: "contact",
        hostname: "localhost",
      },
    ],
    [
      "accion incorrecta",
      {
        success: true,
        action: "otro-formulario",
        hostname: "localhost",
      },
    ],
    [
      "hostname incorrecto",
      {
        success: true,
        action: "contact",
        hostname: "externo.example.test",
      },
    ],
  ])(
    "rechaza la verificacion con %s",
    async (_description, captchaResult) => {
      captchaFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => captchaResult,
      });

      const response = await request(app)
        .post(endpoint)
        .send(validPayload);

      expect(response.status).toBe(422);

      expect(response.body.msg).toBe(
        "No se pudo validar la verificación anti-bot."
      );

      expect(captchaFetch).toHaveBeenCalledTimes(1);
      expect(sendMail).not.toHaveBeenCalled();
      expect(unexpectedDb).not.toHaveBeenCalled();
    }
  );
});

describe("AUD-20 - Indisponibilidad de Turnstile", () => {
  test("bloquea el envio ante un error HTTP de Cloudflare", async () => {
    captchaFetch.mockResolvedValueOnce({
      ok: false,
      status: 503,
    });

    const response = await request(app)
      .post(endpoint)
      .send(validPayload);

    expect(response.status).toBe(503);

    expect(response.body.msg).toBe(
      "La verificación anti-bot no está disponible. Intente más tarde."
    );

    expect(captchaFetch).toHaveBeenCalledTimes(1);
    expect(sendMail).not.toHaveBeenCalled();
    expect(unexpectedDb).not.toHaveBeenCalled();
  });

  test("bloquea el envio ante un fallo de conexion con Cloudflare", async () => {
    captchaFetch.mockRejectedValueOnce(
      new Error("Simulated network failure")
    );

    const response = await request(app)
      .post(endpoint)
      .send(validPayload);

    expect(response.status).toBe(503);

    expect(response.body.msg).toBe(
      "La verificación anti-bot no está disponible. Intente más tarde."
    );

    expect(JSON.stringify(response.body)).not.toContain(
      "Simulated network failure"
    );

    expect(captchaFetch).toHaveBeenCalledTimes(1);
    expect(sendMail).not.toHaveBeenCalled();
    expect(unexpectedDb).not.toHaveBeenCalled();
  });
});

describe("AUD-20 - Rate limiting", () => {
  test("bloquea solicitudes que exceden el limite por IP", async () => {
    for (let index = 0; index < 3; index += 1) {
      const response = await request(app)
        .post(endpoint)
        .send(validPayload);

      expect(response.status).toBe(200);

      expect(response.headers["ratelimit-limit"]).toBe("3");

      expect(response.headers["ratelimit-remaining"]).toBe(
        String(2 - index)
      );
    }

    expect(sendMail).toHaveBeenCalledTimes(3);
    expect(captchaFetch).toHaveBeenCalledTimes(3);

    const limitedResponse = await request(app)
      .post(endpoint)
      .send(validPayload);

    expect(limitedResponse.status).toBe(429);

    expect(limitedResponse.body).toEqual({
      ok: false,
      msg: "Demasiadas solicitudes. Intente nuevamente más tarde.",
    });

    expect(
      limitedResponse.headers["ratelimit-remaining"]
    ).toBe("0");

    expect(
      Number(limitedResponse.headers["retry-after"])
    ).toBeGreaterThan(0);

    expect(sendMail).toHaveBeenCalledTimes(3);
    expect(captchaFetch).toHaveBeenCalledTimes(3);

    expect(unexpectedDb).not.toHaveBeenCalled();
  });
});
describe("AUD-20 - Recuperacion del rate limiting", () => {
  test("restablece el limite al finalizar la ventana", async () => {
    const initialTime = Date.now();

    const clock = jest
      .spyOn(Date, "now")
      .mockReturnValue(initialTime);

    for (let index = 0; index < 3; index += 1) {
      const response = await request(app)
        .post(endpoint)
        .send(validPayload);

      expect(response.status).toBe(200);
    }

    expect(sendMail).toHaveBeenCalledTimes(3);

    // Un milisegundo antes de finalizar la ventana.
    clock.mockReturnValue(initialTime + 59999);

    const blockedResponse = await request(app)
      .post(endpoint)
      .send(validPayload);

    expect(blockedResponse.status).toBe(429);
    expect(blockedResponse.headers["retry-after"]).toBe("1");

    expect(sendMail).toHaveBeenCalledTimes(3);
    expect(captchaFetch).toHaveBeenCalledTimes(3);

    // La ventana de 60 segundos ha finalizado.
    clock.mockReturnValue(initialTime + 60000);

    const recoveredResponse = await request(app)
      .post(endpoint)
      .send(validPayload);

    expect(recoveredResponse.status).toBe(200);

    expect(
      recoveredResponse.headers["ratelimit-remaining"]
    ).toBe("2");

    expect(sendMail).toHaveBeenCalledTimes(4);
    expect(captchaFetch).toHaveBeenCalledTimes(4);

    expect(unexpectedDb).not.toHaveBeenCalled();
  });
});
describe("AUD-20 - Seguridad de proxy", () => {
  test("no confia en cabeceras X-Forwarded-For arbitrarias", async () => {
    expect(app.get("trust proxy")).toBe(false);

    for (let index = 0; index < 3; index += 1) {
      const response = await request(app)
        .post(endpoint)
        .set("X-Forwarded-For", "192.0.2.10")
        .send(validPayload);

      expect(response.status).toBe(200);
    }

    expect(sendMail).toHaveBeenCalledTimes(3);

    const manipulatedResponse = await request(app)
      .post(endpoint)
      .set("X-Forwarded-For", "192.0.2.20")
      .send(validPayload);

    expect(manipulatedResponse.status).toBe(429);

    expect(sendMail).toHaveBeenCalledTimes(3);
    expect(captchaFetch).toHaveBeenCalledTimes(3);

    expect(unexpectedDb).not.toHaveBeenCalled();
  });
});

describe("AUD-20 - Identidad del rate limiting", () => {
  test("cambiar email o dependencia no restablece el limite", async () => {
    for (let index = 0; index < 3; index += 1) {
      const response = await request(app)
        .post(endpoint)
        .send(validPayload);

      expect(response.status).toBe(200);
    }

    const response = await request(app)
      .post(endpoint)
      .send({
        ...validPayload,
        dependenciaId: "1",
        email: "otro-visitante@example.test",
      });

    expect(response.status).toBe(429);

    expect(sendMail).toHaveBeenCalledTimes(3);
    expect(captchaFetch).toHaveBeenCalledTimes(3);
    expect(unexpectedDb).not.toHaveBeenCalled();
  });
});