/**
 * @description 从本地读取对应 key 的数据（同步读取，用于 Store 初始化等必须同步的场景）
 * @param {*} key
 */
export const getStorage = key => {
  try {
    const value = wx.getStorageSync(key)
    if (value) {
      return value
    }
  } catch (e) {
    console.error(`获取指定 ${key} 数据发生错误:`, e)
  }
}
