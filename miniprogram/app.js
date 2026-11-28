// app.js
import extendApi from "@/utils/extendApi"

App({
  globalData: {},
  onLaunch() {
    // 在 wx 全局对象上封装 toast 方法
    wx.toast = extendApi.toast
    wx.modal = extendApi.modal

    let a = 1
  }
})
