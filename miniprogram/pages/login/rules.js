// utils/rules.js
export const loginRules = (isPassword = false) => {
  const rules = {
    username: [
      {
        required: true,
        message: isPassword ? "请输入账号" : "请输入手机号"
      },
      {
        pattern: isPassword ? /^\S+$/ : /^1\d{10}$/,
        message: isPassword ? "账号格式不正确" : "手机号格式不正确"
      }
    ],
    password: [
      { required: true, message: "请输入密码" },
      { min: 6, message: "密码至少为6位" }
    ],
    smsCode: [
      { required: true, message: "请输入验证码" },
      { len: 6, message: "验证码应为6位数字" }
    ],
    agreeTerms: [
      {
        validator: (rule, value, callback) => {
          return value === true ? callback() : callback(new Error("请阅读并同意协议"))
        }
      }
    ]
  }
  return rules
}
