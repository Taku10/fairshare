// client/src/api.js
import axios from "axios";
import { auth } from "./firebase";

const DEFAULT_API_BASE =
  typeof window !== "undefined" && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
    ? "http://localhost:5000/api"
    : `${window.location.origin}/api`;

const API_BASE = import.meta.env.VITE_API_BASE || DEFAULT_API_BASE;

// Let callers handle failures. Axios errors can include authorization headers,
// request bodies and invitation codes embedded in the URL.
async function request(method, path, data) {
  const user = auth.currentUser;
  if (!user) throw new Error("No authenticated user");
  const token = await user.getIdToken(true);
  return axios.request({
    method,
    url: `${API_BASE}${path}`,
    data,
    headers: { Authorization: `Bearer ${token}` },
  });
}

export const apiGet = path => request("get", path);
export const apiPost = (path, data) => request("post", path, data);
export const apiPut = (path, data) => request("put", path, data);
export const apiPatch = (path, data) => request("patch", path, data);
export const apiDelete = path => request("delete", path);
