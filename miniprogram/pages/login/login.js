// 导入计算属性 behavior
const computedBehavior = require("miniprogram-computed").behavior
// 导入用户 behavior
import { userBehavior } from "@/behaviors/userBehavior"
import { loginRules } from "./rules"
import Schema from "async-validator"
import { crossApi } from "cross-promises"
Component({
  // 绑定store
  behaviors: [userBehavior, computedBehavior],
  data: {
    loginType: "USER", // 'USER' 或 'ADMIN'
    currentMode: "password", // 'password' 或 'smsCode'
    pwdVisible: false,
    agreeTerms: false,
    countdown: 0,
    form: {
      password: "",
      smsCode: "",
      username: ""
    }
  },
  lifetimes: {
    attached: function () {
      // 在组件实例进入页面节点树时执行
    },
    detached: function () {
      // 在组件实例被从页面节点树移除时执行
      if (this.timer) {
        clearInterval(this.timer)
      }
    }
  },
  computed: {
    // 判断当前登录方式
    IsPasswordMode(data) {
      return data.currentMode === "password"
    },
    // 判断当前角色
    IsAdmin(data) {
      return data.loginType === "ADMIN"
    }
  },

  methods: {
    // 角色切换
    switchRole(e) {
      const role = e.currentTarget.dataset.role
      if (this.data.loginType === role) return
      this.setData({ loginType: role })
    },

    // 登录方式切换
    toggleLoginMode() {
      this.setData({
        currentMode: this.data.IsPasswordMode ? "smsCode" : "password"
      })
    },

    // 密码显示隐藏切换
    togglePassword() {
      this.setData({
        pwdVisible: !this.data.pwdVisible
      })
    },

    // 输入框文字双向绑定
    handleInput(e) {
      const field = e.currentTarget.dataset.field
      this.setData({
        [`form.${field}`]: e.detail.value
      })
    },

    // 获取验证码
    async getSmsCode() {
      // 倒计时中不重复获取
      if (this.data.countdown > 0) return

      const { confirm } = await crossApi.showModal({
        title: "提示",
        content: "是否确认获取验证码？"
      })
      // 用户点击取消则终止
      if (!confirm) return

      const { form } = this.data
      const rules = loginRules()
      const validator = new Schema({ username: rules.username })
      try {
        await validator.validate({ username: form.username })
      } catch ({ errors }) {
        if (errors && errors.length > 0) {
          wx.showToast({ title: errors[0].message, icon: "none" })
        }
        return
      }

      // 模拟发送验证码成功
      wx.showToast({ title: "验证码已发送", icon: "none" })
      this.setData({ countdown: 60 })

      this.timer = setInterval(() => {
        let nextCountdown = this.data.countdown - 1
        if (nextCountdown <= 0) {
          clearInterval(this.timer)
          this.setData({ countdown: 0 })
        } else {
          this.setData({ countdown: nextCountdown })
        }
      }, 1000)
    },

    // 勾选/取消协议
    toggleAgree() {
      this.setData({
        agreeTerms: !this.data.agreeTerms
      })
    },

    showForgetTip() {
      wx.showToast({
        title: "忘记密码流程待接入",
        icon: "none"
      })
    },

    goAgreement() {
      wx.showToast({ title: "跳转用户服务协议", icon: "none" })
    },

    // 登录按钮点击
    async doLogin() {
      const { agreeTerms, currentMode, IsPasswordMode, form } = this.data
      const schemaRules = loginRules(IsPasswordMode)
      const modeRulesMap = {
        password: schemaRules.password,
        smsCode: schemaRules.smsCode
      }

      const rules = {
        agreeTerms: schemaRules.agreeTerms,
        username: schemaRules.username,
        [currentMode]: modeRulesMap[currentMode]
      }
      const validator = new Schema(rules)

      try {
        await validator.validate({ ...form, agreeTerms })
      } catch ({ errors }) {
        if (errors && errors.length > 0) {
          wx.showToast({ title: errors[0].message, icon: "none" })
        }
        return
      }

      this.loginRequest()
    },
    // 登录请求
    async loginRequest() {
      const { loginType, IsAdmin } = this.data
      wx.showLoading({ title: "登录中...", mask: true })

      // 模拟登录请求耗时
      await new Promise(resolve => setTimeout(resolve, 1000))
      wx.hideLoading()

      // 设置角色到 Store
      await this.setRole(loginType)

      // 根据角色跳转对应的首页
      const targetUrl = IsAdmin ? "/modules/adminModule/pages/home/home" : "/pages/home/home"

      wx.switchTab({ url: targetUrl })
    }
  }
})
