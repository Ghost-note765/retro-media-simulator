# 旧时代影像模拟器 · Retro Media Simulator V1.0

专注 **1995–2010 年模拟向数字过渡期** 视觉质感的纯本地 WebGL2 照片 / GIF / 视频处理应用（零生成式 AI、零云端上传、纯数据驱动预设、支持运行时 GLSL 滤镜插件热加载）。

## 本地开发与构建

```bash
npm install
npm run dev      # 开发热重载 (http://localhost:5173)
npm run build    # 构建生产静态包 (dist/，自动写入 version.json 与 sw.js 同步更新戳)
npm run preview  # 本地预览生产包
```

## Android APK 编译（Capacitor 9）

```bash
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug --no-daemon
# 输出: android/app/build/outputs/apk/debug/app-debug.apk
```

推送至 GitHub `main` 分支后，内置工作流 `.github/workflows/release-apk.yml` 会自动编译并发布最新 `retro-media-simulator.apk` 至 GitHub Releases（`latest` 标签）供手机直接下载。

## 开源算法与历史规范致谢

- **CRT Lottes**：基于 Tim Lottes *CRT-Lottes* (Public Domain) 与 `legacy_shaders/crt_lottes.gdshader` 移植。
- **LCD RGB / GB DMG**：移植自 `legacy_shaders/preview_filters.gdshader`。
- **LCD3x / VBA Color / Sharp Bilinear**：参考 libretro 社区对应 Public Domain 着色器。
- **GBA 反射式液晶**：基于 `legacy_shaders/gba_lcd_display.frag` 与 VBA 色域双模式实现。
- **三套主题设计规范**：参考 Marcin Wichary 整理的 *UI Style Guides* 历史档案（Mac OS 8 Platinum 1997、OpenStep 1996、SGI Indigo Magic 1996、Palm OS 2003、Mac OS X Pro HUD 2009）。


## PWA 自动热更新发布（GitHub Pages / iPad / 手机免重装）

仓库已自带 `.github/workflows/deploy-pages.yml`：
1. 将本仓库推送至 GitHub `main` 分支；
2. 在 GitHub 仓库 `Settings → Pages → Build and deployment → Source` 选择 **GitHub Actions**；
3. 每次推送自动发布最新版至 `https://<用户名>.github.io/<仓库名>/`，iPad / 手机 Safari 打开后点击「分享 → 添加到主屏幕」，后续每次更新均自动弹窗热更新。
