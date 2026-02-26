import js from "@eslint/js" //js规范（标准的）
import globals from "globals" //环境
import { defineConfig } from "eslint/config" //配置
import eslintConfigPrettier from "eslint-config-prettier" // prettier
const ignores = ["**/node_modules/**", ".*", "**/miniprogram_npm/**"]
export default defineConfig([
  { ignores }, // 全局忽略
  {
    files: ["**/*.{js,mjs,cjs}"], //匹配文件
    plugins: { js },
    extends: ["js/recommended"], //js规范
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
        wx: true,
        App: true,
        Page: true,
        getCurrentPages: true,
        getApp: true,
        Component: true,
        requirePlugin: true,
        requireMiniProgram: true
      }
    }, //全局变量 window
    ...eslintConfigPrettier,
    rules: {}
  }
])
