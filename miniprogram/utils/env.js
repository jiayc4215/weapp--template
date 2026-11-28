// 获取小程序账号信息
const accountInfo = wx.getAccountInfoSync()
const commonConfig = {
  env: "https://xxx.com"
}
const testConfig = {
  env: "https://xxx.com"
}
const localConfig = {
  env: "http://localhost:8080"
}
const baseApi = {
  develop: {
    ...localConfig
  },
  trial: {
    ...testConfig
  },
  release: {
    ...commonConfig
  }
}

// 获取当前环境的配置
const getEnvConfig = () => {
  try {
    const envVersion = accountInfo.miniProgram.envVersion || "release"
    return baseApi[envVersion] || baseApi.release
  } catch {
    // 降级使用正式环境配置
    return baseApi.release
  }
}
const { env } = getEnvConfig()

export { env }
