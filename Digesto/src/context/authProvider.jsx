import PropTypes from "prop-types";
import { useEffect, useState } from "react";
import { AuthContext } from "./authContext";
import { setAccessToken, clearAccessToken } from "../services/authservices";
import { setGlobalLogout } from "./globalLogout";
import api from "../api/axiosPrivate";

const HAD_SESSION_KEY = "digesto:had-session";

const getHadSession = () => {
  try {
    return localStorage.getItem(HAD_SESSION_KEY) === "true";
  } catch {
    return false;
  }
};

const saveHadSession = () => {
  try {
    localStorage.setItem(HAD_SESSION_KEY, "true");
  } catch {
    // El almacenamiento puede estar restringido.
  }
};

const removeHadSession = () => {
  try {
    localStorage.removeItem(HAD_SESSION_KEY);
  } catch {
    // La limpieza de sesión debe continuar.
  }
};

export const AuthProvider = ({ children }) => {
  const [auth, setAuth] = useState({
    user: null,
    loading: true,
    sessionExpired: false,
  });

  const hardLogout = async (expired = false) => {
    try {
      await api.post("/auth/logout");
    } catch {
      // Aunque el endpoint falle, se limpia la sesión local.
    } finally {
      removeHadSession();

      try {
        clearAccessToken();
      } finally {
        setAuth({
          user: null,
          loading: false,
          sessionExpired: expired,
        });
      }
    }
  };

  const logout = () => {
    void hardLogout(false).catch((error) => {
      console.error("Error durante el cierre de sesión:", error);
    });
  };

  const login = async (email, password) => {
    const { data } = await api.post(
      "/auth/login",
      { email, password },
      { withCredentials: true }
    );

    setAccessToken(data.accessToken);
    saveHadSession();

    setAuth({
      user: data.user,
      loading: false,
      sessionExpired: false,
    });

    return data;
  };

  useEffect(() => {
    setGlobalLogout(hardLogout);
  }, []);

  useEffect(() => {
    const restoreSession = async () => {
      if (!getHadSession()) {
        clearAccessToken();

        setAuth({
          user: null,
          loading: false,
          sessionExpired: false,
        });

        return;
      }

      try {
        const { data } = await api.post("/auth/refresh-token");

        setAccessToken(data.accessToken);
        saveHadSession();

        setAuth({
          user: data.user,
          loading: false,
          sessionExpired: false,
        });
      } catch (error) {
        const status = error?.response?.status;

        removeHadSession();
        clearAccessToken();

        setAuth({
          user: null,
          loading: false,
          sessionExpired: status !== 401,
        });
      }
    };

    void restoreSession().catch((error) => {
      console.error("Error al restaurar la sesión:", error);

      removeHadSession();

      try {
        clearAccessToken();
      } finally {
        setAuth({
          user: null,
          loading: false,
          sessionExpired: false,
        });
      }
    });
  }, []);

  const value = { auth, logout, login, api };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

AuthProvider.propTypes = {
  children: PropTypes.node.isRequired,
};
