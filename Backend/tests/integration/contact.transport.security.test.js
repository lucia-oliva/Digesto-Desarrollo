import request from "supertest";
import {
  describe,expect,test,
} from "@jest/globals";
import {
  app,captchaFetch,endpoint,sendMail,unexpectedDb,validPayload,setupContactSecurityTests,
} from "../helpers/contactSecurityMocks.js";

setupContactSecurityTests();

describe("AUD-20 - Seguridad del transporte de correo", () => {
  test("permite un contacto anonimo con destino autorizado", async () => {
    const response = await request(app)
      .post(endpoint)
      .send(validPayload);

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);

    expect(captchaFetch).toHaveBeenCalledTimes(1);

    expect(sendMail).toHaveBeenCalledTimes(1);

    expect(sendMail).toHaveBeenCalledWith({
      from: "digesto@example.test",
      to: "exactas@example.test",
      subject: `Nuevo mensaje de: ${validPayload.nombre}`,
      text: validPayload.mensaje,
      replyTo: validPayload.email,
    });

    expect(unexpectedDb).not.toHaveBeenCalled();
  });
});

describe("AUD-20 - Destinatarios autorizados", () => {
  test.each([
    ["1", "aplicadas@example.test"],
    ["2", "exactas@example.test"],
    ["3", "salud@example.test"],
    ["4", "sociales@example.test"],
    ["5", "humanas@example.test"],
    ["20", "consejo_superior@example.test"],
    ["22", "chepes@example.test"],
    ["23", "catuna@example.test"],
    ["24", "aimogasta@example.test"],
    ["25", "chamical@example.test"],
    ["26", "villa_union@example.test"],
  ])(
    "la dependencia %s envia exclusivamente a %s",
    async (dependenciaId, expectedRecipient) => {
      const response = await request(app)
        .post(endpoint)
        .send({
          ...validPayload,
          dependenciaId,
        });

      expect(response.status).toBe(200);
      expect(sendMail).toHaveBeenCalledTimes(1);

      expect(sendMail).toHaveBeenCalledWith({
        from: "digesto@example.test",
        to: expectedRecipient,
        subject: `Nuevo mensaje de: ${validPayload.nombre}`,
        text: validPayload.mensaje,
        replyTo: validPayload.email,
      });

      expect(unexpectedDb).not.toHaveBeenCalled();
    }
  );
});

describe("AUD-20 - Proteccion anti-relay", () => {
  test.each([
    ["to", "externo@example.test"],
    ["cc", "externo@example.test"],
    ["bcc", "externo@example.test"],
    ["from", "externo@example.test"],
    ["replyTo", "externo@example.test"],
    ["destinatario", "externo@example.test"],
    ["recipient", "externo@example.test"],
    ["recipients", ["externo@example.test"]],
    ["headers", { Bcc: "externo@example.test" }],
    [
      "envelope",
      {
        from: "externo@example.test",
        to: ["externo@example.test"],
      },
    ],
  ])(
    "rechaza el campo SMTP no autorizado %s",
    async (field, value) => {
      const response = await request(app)
        .post(endpoint)
        .send({
          ...validPayload,
          [field]: value,
        });

      expect(response.status).toBe(400);

      expect(response.body.msg).toBe(
        "La solicitud contiene campos no permitidos."
      );

      expect(sendMail).not.toHaveBeenCalled();
      expect(captchaFetch).not.toHaveBeenCalled();
      expect(unexpectedDb).not.toHaveBeenCalled();
    }
  );
});

describe("AUD-20 - Validacion de datos", () => {
  test.each([
    ["dependencia numerica", { dependenciaId: 2 }],
    ["dependencia inexistente", { dependenciaId: "999" }],
    ["nombre demasiado corto", { nombre: "A" }],
    ["nombre demasiado largo", { nombre: "A".repeat(101) }],
    ["email invalido", { email: "correo-invalido" }],
    [
      "email demasiado largo",
      { email: "a".repeat(242) + "@example.test" },
    ],
    [
      "multiples direcciones de correo",
      { email: "uno@example.test,dos@example.test" },
    ],
    [
      "saltos de linea en email",
      { email: "visitante@example.test\r\nBcc: externo@example.test" },
    ],
    ["mensaje vacio", { mensaje: "" }],
    ["mensaje demasiado largo", { mensaje: "A".repeat(5001) }],
    ["mensaje como objeto", { mensaje: { texto: "consulta" } }],
    ["mensaje con caracter nulo", { mensaje: "Consulta\0" }],
  ])(
    "rechaza %s sin invocar el transporte",
    async (_description, overrides) => {
      const response = await request(app)
        .post(endpoint)
        .send({
          ...validPayload,
          ...overrides,
        });

      expect(response.status).toBe(422);
      expect(sendMail).not.toHaveBeenCalled();
      expect(captchaFetch).not.toHaveBeenCalled();
      expect(unexpectedDb).not.toHaveBeenCalled();
    }
  );
});

describe("AUD-20 - Proteccion de cabeceras", () => {
  test.each([
    ["nombre con CRLF interno", {
      nombre: "Ana\r\nPérez",
    }],
    ["nombre con CRLF al inicio", {
      nombre: "\r\nAna Pérez",
    }],
    ["nombre con CRLF al final", {
      nombre: "Ana Pérez\r\n",
    }],
    ["nombre con caracter nulo", {
      nombre: "Ana\0Pérez",
    }],
    ["email con CRLF al inicio", {
      email: "\r\nvisitante@example.test",
    }],
    ["email con CRLF al final", {
      email: "visitante@example.test\r\n",
    }],
    ["email con caracter nulo", {
      email: "visitante\0@example.test",
    }],
  ])(
    "rechaza %s",
    async (_description, overrides) => {
      const response = await request(app)
        .post(endpoint)
        .send({
          ...validPayload,
          ...overrides,
        });

      expect(response.status).toBe(422);
      expect(sendMail).not.toHaveBeenCalled();
      expect(captchaFetch).not.toHaveBeenCalled();
      expect(unexpectedDb).not.toHaveBeenCalled();
    }
  );
});

describe("AUD-20 - Conservacion del comportamiento legitimo", () => {
  test("permite mensajes con varias lineas", async () => {
    const mensaje = "Buenos días.\nNecesito información.";

    const response = await request(app)
      .post(endpoint)
      .send({
        ...validPayload,
        mensaje,
      });

    expect(response.status).toBe(200);
    expect(sendMail).toHaveBeenCalledTimes(1);

    expect(sendMail).toHaveBeenCalledWith({
      from: "digesto@example.test",
      to: "exactas@example.test",
      subject: "Nuevo mensaje de: Ana Pérez",
      text: mensaje,
      replyTo: "visitante@example.test",
    });
  });
});

describe("AUD-20 - Tratamiento de errores SMTP", () => {
  test("devuelve un error controlado sin exponer detalles SMTP", async () => {
    const smtpError = new Error(
      "SMTP authentication failed: fake-secret"
    );

    smtpError.code = "EAUTH";
    smtpError.responseCode = 535;
    smtpError.command = "AUTH";
    smtpError.hostname = "smtp.example.test";

    sendMail.mockRejectedValueOnce(smtpError);

    const response = await request(app)
      .post(endpoint)
      .send(validPayload);

    expect(response.status).toBe(502);

    expect(response.body).toEqual({
      ok: false,
      msg: "No se pudo enviar el correo. Intente nuevamente más tarde.",
    });

    expect(response.text).not.toContain("fake-secret");
    expect(response.text).not.toContain("EAUTH");
    expect(response.text).not.toContain("smtp.example.test");
    expect(response.text).not.toContain(smtpError.message);

    expect(response.body).not.toHaveProperty("stack");
    expect(response.body).not.toHaveProperty("cause");
    expect(response.body).not.toHaveProperty("code");
    expect(response.body).not.toHaveProperty("responseCode");

    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(captchaFetch).toHaveBeenCalledTimes(1);
    expect(unexpectedDb).not.toHaveBeenCalled();
  });
});