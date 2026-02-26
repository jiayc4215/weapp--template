import WxRequest from "./request"
import { env } from "./env"
import { getStorage, removeStorage } from "./storage"
import { model } from "./extendApi"

// 是否显示重新登录
let isRelogin = { show: false }
// ----------------- 实例化 ----------------------
// 对 WxRequest 进行实例化
const instance = new WxRequest({
  baseURL: env,
  timeout: 15000
})

// 配置请求拦截器
instance.interceptors.request = config => {
  try {
    const token = getStorage("appToken")

    // 设置token
    config.header["token"] = token

    return config
  } catch (error) {
    return Promise.reject(error)
  }
}

// 响应拦截器
instance.interceptors.response = response => {
  const { isSuccess, data } = response
  // isSuccess: false 表示是网络超时或其他问题，提示 网络异常，同时将返回即可
  if (!isSuccess) {
    handleAuthorized("网络异常，请稍后重试~")
    return response
  }
  switch (data.code) {
    case 1:
      return data
    case -1:
      handleAuthorized("登录状态已过期，请重新登录", true)
      // 将错误继续向下传递
      return Promise.reject(response)
    case -2:
      handleAuthorized("请求参数缺token,请重新登录", true)
      // 将错误继续向下传递
      return Promise.reject(response)

    default:
      handleAuthorized(data.msg || "未知错误")
      // 将错误继续向下传递
      return Promise.reject(response)
  }
}

/**
 * // 控制多个接口触发，弹框只出现一次
 * @param {提示信息} title
 * @param {是否重新登录} isGologin
 */
async function handleAuthorized(title, isGologin = false) {
  if (isRelogin.show) {
    return
  }
  isRelogin.show = true
  await model({
    title: "提示",
    content: title,
    showCancel: false
  })
  if (isGologin) {
    // 清空token
    removeStorage("appToken")
    //  返回首页
    wx.reLaunch({
      url: "/modules/application/pages/login/login"
    })
  }
  // 重置弹框状态
  setTimeout(() => {
    isRelogin.show = false
  }, 1500)
}

// 将 WxRequest 的实例通过模块化的方式暴露出去
export default instance
