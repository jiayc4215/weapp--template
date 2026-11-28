import { userStore } from "@/stores/userStore"
import { storeBindingsBehavior } from "mobx-miniprogram-bindings"

Component({
  behaviors: [storeBindingsBehavior],
  storeBindings: {
    store: userStore,
    fields: ["role"]
  },
  data: {
    active: 0,
    list: []
  },

  methods: {
    onChange(event) {
      this.setData({ active: event.detail })
      wx.switchTab({
        url: this.data.list[event.detail].url
      })
    },

    init() {
      const role = this.data.role

      const userList = [
        {
          icon: "home-o",
          text: "首页",
          url: "/pages/home/home"
        },
        {
          icon: "shop-o",
          text: "市场",
          url: "/pages/market/market"
        },
        {
          icon: "qr-invalid",
          text: "功能",
          url: "/pages/function/function"
        },
        {
          icon: "contact-o",
          text: "我的",
          url: "/pages/my/my"
        }
      ]

      const adminList = [
        {
          icon: "home-o",
          text: "首页",
          url: "/modules/adminModule/pages/home/home"
        },
        {
          icon: "shop-o",
          text: "市场",
          url: "/modules/adminModule/pages/market/market"
        },
        {
          icon: "qr-invalid",
          text: "功能",
          url: "/modules/adminModule/pages/function/function"
        },
        {
          icon: "contact-o",
          text: "我的",
          url: "/modules/adminModule/pages/my/my"
        }
      ]

      const list = role === "ADMIN" ? adminList : userList

      const page = getCurrentPages().pop()
      this.setData({
        list,
        active: list.findIndex(item => item.url === `/${page.route}`)
      })
    }
  }
})
