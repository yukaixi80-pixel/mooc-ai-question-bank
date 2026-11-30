# 第三方许可

下表列出发行包内的外部代码。许可证原文位于 `licenses/`。

| 组件 | 版本或提交 | 许可证 | 使用及修改 |
|---|---|---|---|
| [AI-Quiz-Assistant](https://github.com/Amazingusb/AI-Quiz-Assistant/tree/48777cf87f8be79713c627a826eea0533acf9e97) | 1.0.0，48777cf87f8be79713c627a826eea0533acf9e97 | [MIT](licenses/AI-Quiz-Assistant-MIT.txt) | `lib/ai.js` 适配其 service worker 的 OpenAI 兼容请求，重写 URL 校验、消息组织、超时、密钥获取及响应验证。 |
| [QuizVault for EduQuiz](https://github.com/kieugiathinhphat/quizvault-eduquiz/tree/f6fc53b58a5348062ccdacf23b7e2e3274e47fcd) | 1.0.0，f6fc53b58a5348062ccdacf23b7e2e3274e47fcd | [MIT](licenses/QuizVault-MIT.txt) | `lib/quizvault-json.js` 原样复用 `lib/exporters.js` 的 `toJson` 函数。 |
| [docx](https://www.npmjs.com/package/docx/v/9.16.2) | 9.16.2 | [MIT](licenses/docx-MIT.txt) | `vendor/docx.mjs` 是原样分发的 `dist/index.mjs`。SHA-256 为 `ce3642f005935e77167b7f396375dae1b134557918131d92828d074e8e0557ae`。 |
| [fflate](https://www.npmjs.com/package/fflate/v/0.8.3) | 0.8.3 | [MIT](licenses/fflate-MIT.txt) | docx 发布件中内联的 ZIP 代码。 |
| [Nano ID](https://www.npmjs.com/package/nanoid/v/6.0.1) | 6.0.1 | [MIT](licenses/nanoid-MIT.txt) | docx 发布件中内联的 non-secure ID 辅助代码。 |
| [@oxc-project/runtime](https://www.npmjs.com/package/@oxc-project/runtime/v/0.156.0) | 0.156.0 | [MIT](licenses/oxc-runtime-LICENSE.txt) | docx 发布件中内联的编译辅助代码。 |
