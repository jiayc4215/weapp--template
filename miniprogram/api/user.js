import http from "../utils/http"

export const reqLogin = data => {
  return http.post(`/auth/login`, data)
}
