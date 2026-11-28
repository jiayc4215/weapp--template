// 导入 observable 函数用于创建可观察对象
// 导入 action 修改 store 中的可观察状态
import { observable, action } from "mobx-miniprogram"
import { getStorage, setStorage } from "@/utils/storage"

// 创建 store 对象，存储应用的状态
export const userStore = observable({
  // 创建可观察状态 token
  token: getStorage("token") || "",
  // 用户信息
  userInfo: getStorage("userInfo") || {},
  // 用户角色
  role: getStorage("role") || "",

  // 对 token 进行修改
  setToken: action(function (token) {
    this.token = token
    setStorage("token", token)
  }),

  // 设置用户信息
  setUserInfo: action(function (userInfo) {
    this.userInfo = userInfo
    setStorage("userInfo", userInfo)
  }),

  // 设置用户角色
  setRole: action(function (role) {
    this.role = role
    setStorage("role", role)
  })
})
