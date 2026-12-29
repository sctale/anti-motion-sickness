# Anti Motion Sickness 项目开发规范

## 项目简介

防晕车助手是基于 **Android 原生 ForegroundService + WindowManager** 实现的 iOS Vehicle Motion Cues 风格 App，通过屏幕边缘的动态圆点帮助缓解乘车时的晕车症状。

### 技术栈

| 类别 | 技术 |
|------|------|
| 框架 | React Native + Expo SDK 56 |
| 版本 | React Native 0.85.3 / React 19.2.3 / TypeScript 6.0 |
| 原生层 | Kotlin 2.x (ForegroundService、Custom View、WindowManager) |
| 传感器 | Android SensorManager (TYPE_ROTATION_VECTOR) |
| 悬浮窗 | TYPE_APPLICATION_OVERLAY 系统级窗口 |
| 最低支持 | Android 7.0 (API 24)（实测 APK `sdkVersion:'24'`，由 RN 0.85 决定） |
| 目标 | Android 16 (API 36) |

---

## Expo 版本

Read the exact versioned docs at https://docs.expo.dev/versions/v56.0.0/ before writing any code.

当前使用的依赖：

```json
{
  "expo": "~56.0.8",
  "expo-constants": "~56.0.4",
  "expo-haptics": "^56.0.3",
  "expo-sensors": "^56.0.5",
  "expo-system-ui": "~56.0.5",
  "react": "19.2.3",
  "react-native": "0.85.3",
  "react-native-safe-area-context": "~5.6.0"
}
```

---

## 关键技术架构

```
React Native (JS)
       ↓
OverlayModule (Native Module 桥接)
       ↓
OverlayService (Foreground Service)
       ↓
SensorManager → SensorFusion → MotionCueEngine
       ↓
OverlayManager → OverlayView (Canvas 绘制左右两列圆点)
       ↓
TYPE_APPLICATION_OVERLAY 窗口
```

### 原生 Android 模块结构

原生源码**纳入版本管理**，存放于 `native/android/`，由 Config Plugin 在 prebuild 时注入 `android/`：

```
plugins/withOverlayModule.js   # Config Plugin：复制/清理 .kt + 注册前台服务/磁贴/Package + 图标
native/android/
├── OverlayService.kt        # 前台服务：传感器回退、独立线程 + 60Hz 合并、息屏暂停、通知与「停止」⭐
├── OverlayView.kt           # Canvas 自定义 View：左右各 8 个圆点，行程由边缘带几何推出 ⭐
├── OverlayManager.kt        # WindowManager 悬浮窗管理（不聚焦、不拦截触摸）⭐
├── OverlayModule.kt         # RN 桥接：权限 / 启停 / 设置 / 通知权限 / 添加磁贴 / 通用偏好 ⭐
├── OverlayPackage.kt        # RN Package 注册 ⭐
├── MotionCueTileService.kt  # Quick Settings 磁贴：下拉栏直接开关圆点 ⭐
├── SettingsStore.kt         # SharedPreferences：自动模式 / 灵敏度 / 界面偏好的唯一真源 ⭐
├── CrashCapture.kt          # 未捕获异常落盘到 last_crash：没有真机日志时靠它拿堆栈 ⭐
├── SensorFusion.kt          # 世界坐标系融合、重力扣除回退、世界垂直轴偏航角速度 ⭐
├── MotionCueEngine.kt       # 姿态自适应映射、死区、临界阻尼弹簧、迟滞、灵敏度 ⭐
├── SamplingPolicy.kt        # 静止降档 / 运动回档的采样强度策略（纯逻辑，可在 JVM 验证）⭐
├── OverlayGeometry.kt       # 边缘带排布的纯几何：行程、钳位、列位置（不变量由断言守住）⭐
├── MotionInput.kt           # 多路传感器原始值 → 融合入参（纯 Kotlin，服务与预览共用）⭐
├── SensorKit.kt             # 传感器选型与回退（唯一真源，含给界面看的传感器说明）⭐
├── CuePreview.kt            # App 内预览 / 自检数据源（复用同一套融合与引擎）⭐
├── UiStrings.kt             # 用户可见名称唯一真源（磁贴标签 / 通知标题 / 通知渠道）⭐
└── RotationMath.kt          # 旋转矢量 → 旋转矩阵（纯数学，与 Android 约定一致）

# prebuild 后会被注入到：
# android/app/src/main/java/com/anonymous/anticarsicknessrn/
```

> ⚠️ 不要直接修改 `android/` 下的 Kotlin 文件（prebuild 会重建）。所有原生改动请改 `native/android/`。
> ⚠️ `.gitignore` 必须用根锚定 `/android/`，否则 `native/android/` 会被一并忽略（历史踩坑）。
> ⚠️ 设置只有一个真源 `SettingsStore`（原生 SharedPreferences）：**不要**再引入 AsyncStorage，
>    磁贴与前台服务都是原生组件，读不到 JS 存储。

### React Native 代码结构

```
src/
├── native/
│   └── OverlayNative.ts            # 原生桥的类型化契约 + 错误码 + 灵敏度档位 ⭐
├── hooks/
│   ├── useOverlayService.ts        # 控制原生服务（权限 / 启停 / 设置 / 状态同步）
│   ├── OverlayServiceContext.tsx   # 服务状态单例上下文（跨页面共享，避免两份状态）⭐
│   ├── usePreference.ts            # 原生 SharedPreferences 偏好 Hook ⭐
│   ├── useActivityRecognition.ts   # 乘车检测（扣除重力的线性加速度）
│   └── useVibrationService.ts      # 震动服务
├── components/
│   └── ui.tsx                      # 界面基元：Tap / Card / Row / Toggle / Segmented / Button / Banner / FadeIn ⭐
├── theme/
│   └── tokens.ts                   # 设计令牌唯一真源（浅/深两套色、间距、圆角、字号、动效）⭐
├── screens/
│   ├── VehicleMotionScreen.tsx     # 主功能屏（自动模式 / 灵敏度 / 添加磁贴）
│   └── CarDetectionScreen.tsx      # 乘车检测屏（震动偏好 + 乘车联动）
└── utils/
    └── constants.ts                # JS 层常量（乘车检测 / 震动；运动学参数在原生层）
```

**注意**：实际运动处理在 **原生 Kotlin** 层（`OverlayService.kt` / `MotionCueEngine.kt`），JS 层只是服务控制。
服务状态在 App 根部由 `OverlayServiceProvider` 提供，页面一律用 `useOverlayServiceContext()`，
不要再各页面各自 `useOverlayService()`（那会产生两份权限/运行状态）。

### 界面规范（v0.3.19 起）

| 规则 | 原因 |
|------|------|
| 颜色/间距/圆角/字号/动效时长**只从 `src/theme/tokens.ts` 取** | 之前每个界面各写各的（首页浅色、二级页深色，圆角 10~24，间距 8/12/16/20/32 混用），这是「页面像模板」的直接原因 |
| **全站只有一个强调色**（Signal Teal）。「可点」与「正在生效」共用 `accent`，实心按钮用 `button` | 上一版靛蓝 + 绿 + 青三个色互相抢焦点；多一个彩色就多一份噪声 |
| 改色值必须**在浏览器里量过对比度**再落地（深浅两套 11 组配对最低 ≥4.5:1） | 目测「看着还行」的浅色主题白字按钮实际只有 3.4:1，小字全部不过 AA |
| 点阵母题几何只在 `tools/icons/icon-mark.js` 定义一次；RN 侧由 `tools/verify/mark-sync.mjs` 逐值比对 | Metro 不能 import `tools/`，`DotMatrixMark.tsx` 只能抄一份 —— 抄就必须有守卫，否则图标和应用里的标志会慢慢长成两个形状 |
| **预览舱底色锁死为夜色**（`stage` 常量，不随主题翻） | 它模拟的是悬浮在用户屏幕上的白色圆点；跟主题翻成浅底白点就成了空心环，用户在预览里看到的不是他上车会看到的 |
| 界面一律用 `src/components/ui.tsx` 的基元（`Tap` `Card` `Row` `Toggle` `Segmented` `Button` `Banner` `Pill` `StatusDot` `Chevron` `FadeIn`） | 裸 `TouchableOpacity` 没有按压反馈、系统 `Switch` 在 Android 上风格不统一、hint/error 各处自摆会叠成一串 |
| **不用 emoji 当图标**，箭头/状态点用画的（`Chevron` / `StatusDot`） | emoji 是「廉价感」的第一来源，而且各 ROM 字形不统一 |
| 必须同时支持浅色与深色（`useTheme()` / `useIsDark()`） | 一半使用场景在车内或暗光下 |
| 会改原生状态的开关一律**乐观更新**（先改界面，失败回滚） | 等 JNI 回包才动界面，用户以为没点上，会重复点 |
| 耗时操作（启动/停止服务）必须有**忙碌态**并禁用按钮 | 同上，重复点击会叠发多次原生调用 |
| 动画一律 `Animated` + `useNativeDriver: true`（改布局属性的除外） | 不引新依赖（无 reanimated），且动画跑在 UI 线程不掉帧 |
| **预览必须复用原生同一套融合与引擎**（`CuePreview` + `MotionInput`），排布常量经 `getOverlayGeometry` 下发 | 在 JS 另写一套「看起来像」的动画，就会出现「预览很好、真机不灵」且无从对照 |
| 用户可见名称只在 `native/android/UiStrings.kt` 与 `src/theme/brand.ts` 定义 | 一个功能四个名字时，用户在通知栏看到的名字在应用里找不到入口 |
| **路由用 state 手管，就必须自己接 `BackHandler`** | RN 的行为是「没有任何监听返回 true 就 `exitApp()`」（`BackHandler.android.js`）。没有导航库时不接这一层，Android 16 边缘手势一划就整个 App 退出，而不是回主页 |


### 运动提示算法（对标 Apple Vehicle Motion Cues）

方向语义（模拟「车窗外景物流向」）：

| 车辆运动 | 圆点运动 |
|---------|---------|
| 加速前进 | 自上而下流动 |
| 刹车 | 自下而上流动 |
| 左转 | 整体向右移动 |
| 右转 | 整体向左移动 |

实现要点：

1. **转向检测用世界垂直轴偏航角速度**（`R · gyro`，与手持姿态无关）。**不要**直接用设备 Z 轴陀螺仪：竖握手机时车头转向的分量在设备 Y 轴上，只用 Z 轴会完全无响应。
2. **前进方向由姿态自适应推断**：竖握时 ≈ 屏幕背面朝向（手机顶部朝上、屏幕朝乘客），平放时 ≈ 屏幕上边缘朝向，按屏幕倾角平滑混合。
3. **不要使用世界坐标 Y 轴（磁北）作为前进方向** —— 车头朝向与磁北无关。
4. 横向提示同时使用偏航角速度（瞬时、跟手）与横向加速度（转弯持续力），两者符号一致。
5. 使用临界阻尼弹簧平滑，不使用一阶/二阶「提前 N ms 预测」。
6. **线程约定**：`OverlayService` 的融合与引擎只在传感器 `HandlerThread` 上被读写；
   主线程（`onStartCommand`、息屏广播、`applySettings`）一律 `sensorHandler.post` 投递，
   跨线程引用（`cueEngine`、`overlayManager`）标 `@Volatile`。新增设置项若会影响引擎参数，
   走「重建引擎 + post 替换」，不要在主线程就地改 `CueConfig`。
7. 灵敏度只缩放「满行程参考输入」，**不要**用它放大 `maxOffsetXdp/maxOffsetYdp`
   —— 位移上限必须与 `OverlayView` 的边缘带几何一致，否则又会被静默裁剪、两列不同步。
8. **服务里不允许有能逃出去的异常**：`onCreate` / `onStartCommand` / 传感器线程上的每帧计算
   抛出未捕获异常就是整个进程崩溃，用户看到的正是「点开就闪退」（v0.3.11 前的一次重写
   删掉了包 `try/catch` 的那层，把这个崩溃路径带了回来）。
   因此 `startForegroundSafely()` 只返回布尔、由调用方 `stopSelf()`，`runPipeline()` 单帧失败记 warn、
   连续失败到上限才带原因收场。**新增的耗时/易抛调用一律走同样的模式**：
   捕获 → 记 `REASON_*` → 体面停止，绝不无声吞帧，也绝不让异常穿透到 Looper。
   `OverlayModule` 侧必须把已记录的原因如实 `reject`，否则会被轮询超时分支吞成「启动超时」，
   把真实病根（省电策略、通知被禁）盖掉。
9. **采样档位只在传感器线程上改，且改一次要付一次「注销+重注册」的代价**
   （`SensorManager` 没有修改采样率的公开 API）。`SamplingPolicy` 是纯逻辑、可在 JVM 验证；
   `OverlayService` 里的切换必须 `handler.post` 出去，不能在 `onSensorChanged` 回调里直接注销自己。
   切换失败要整体重建注册并回到最高档 —— 宁可多耗电，也不能让传感器悄悄全掉、圆点冻住。

### 关键参数

| 参数 | 值 | 说明 |
|------|-----|------|
| 圆点数量 | 16（左右各 8） | 纵向分布：竖屏 15%~85%、横屏 10%~90%（`OverlayGeometry.spanFor`），几何量全在 `OverlayGeometry` |
| 边缘带宽度 | ≤ 56dp | 圆点不侵入内容区 |
| 水平 / 垂直满行程 | ±20dp / ±48dp | 横向受边缘带几何限制，必须 ≤ `OverlayGeometry.MAX_SHIFT_X_DP`（20.375，公式给出）；违反会被断言抓住 |
| 满行程参考输入 | 偏航 0.55 rad/s / 横向 3.5 m/s² / 纵向 3.0 m/s² | 各自归一到满行程，避免普通驾驶直接顶到钳位 |
| 横向通道配比 | 偏航 0.65 / 横向加速度 0.35 | 两路符号一致，按权重合成（**不能**各按满增益相加） |
| 死区 | 0.12 m/s²，0.015 rad/s | 抑制静止噪声 |
| 弹簧 | ω=12 rad/s，ζ=1.0 | 无过冲，约 0.25s 跟上 |
| 自动模式（迟滞） | 进入 0.30 m/s² 或 0.06 rad/s，需连续 600ms；维持 0.12 m/s² 或 0.02 rad/s；静止 10s 淡出（0.8s） | 短暂晃动不闪现；匀速巡航的弱信号不会闪断 |
| 计算与重绘帧率 | 合并到 60Hz | 传感器按当前档位采样，回调跑在独立 HandlerThread |
| 采样率（自适应） | 有运动 GAME(~50-100Hz) / 静止 20s → UI(~66ms) / 静止 120s → NORMAL(~200ms) | `SamplingPolicy`；强度达到 0.08 **或圆点仍在显示**就立刻回 GAME。息屏一律注销传感器 |
| ↳ 低档位的代价 | 从 LOW 回档到跟手约 0.4~0.6s | 弹簧的 `dt` 被钳在 50ms（数值稳定性需要），200ms 采样时积分被压慢；所以降档只发生在「圆点没在显示」的等待期，行车途中不降 |
| 窗口类型 | TYPE_APPLICATION_OVERLAY | 系统级悬浮窗，不拦截触摸 |
| 横屏朝向 | `screenOrientation = SCREEN_ORIENTATION_FULL_SENSOR` + cutout `ALWAYS` | Activity 锁竖屏（`app.json orientation: portrait`），悬浮窗**必须显式声明跟随旋转**，否则横屏时窗口仍是竖屏的一条，圆点落在屏幕中间而不是两侧 |
| 灵敏度档位 | 低 0.7 / 中 1.0 / 高 1.4 / **极高 1.8** | 只缩放满行程参考输入（红线 7）；范围由 `SettingsStore.SENSITIVITY_MIN/MAX` 钳位，加档位只改这一处 + JS 档位表 |

> 运动学参数定义于 [`native/android/MotionCueEngine.kt`](./native/android/MotionCueEngine.kt) 的 `CueConfig`；
> 圆点排布定义于 [`native/android/OverlayGeometry.kt`](./native/android/OverlayGeometry.kt)（唯一真源，`OverlayView` 只画不算）；
> 采样档位定义于 [`native/android/SamplingPolicy.kt`](./native/android/SamplingPolicy.kt)；
> JS 层常量见 [`src/utils/constants.ts`](./src/utils/constants.ts)。

### 算法验证（改算法后必须跑）

核心算法是纯 Kotlin、不依赖 Android API，可在 JVM 上回归：

```bash
bash tools/verify/run.sh
```

覆盖 20 组场景（含 2 项姿态矩阵自检）：竖握/平放 × 加速/刹车/左转/右转、车头朝任意朝向、噪声抑制、自动模式淡入淡出、重力回退、极端限幅、倾斜姿态下纯重力不泄漏、转弯动态范围（防饱和）、自动模式迟滞、静止降档/运动回档、档位切换不抖动、圆点显示中不降档、灵敏度档位单调（含极高）与横屏排布、MotionInput 共享采样缓存与姿态可信度。共 78 项断言。
修改 `SensorFusion.kt` / `MotionCueEngine.kt` / `RotationMath.kt` / `SamplingPolicy.kt` / `OverlayGeometry.kt` / `MotionInput.kt` 后必须全部断言通过。

### AndroidManifest 关键配置

```xml
<!-- 权限 -->
<uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW"/>
<uses-permission android:name="android.permission.FOREGROUND_SERVICE"/>
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_SPECIAL_USE"/>
<uses-permission android:name="android.permission.POST_NOTIFICATIONS"/>

<!-- 服务：前台服务（由 Config Plugin 注入） -->
<service
  android:name=".OverlayService"
  android:exported="false"
  android:foregroundServiceType="specialUse">
  <property
    android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
    android:value="Vehicle Motion Cues display to prevent motion sickness"/>
</service>

<!-- 服务：Quick Settings 磁贴（由 Config Plugin 注入） -->
<service
  android:name=".MotionCueTileService"
  android:exported="true"
  android:label="防晕圆点"
  android:icon="@drawable/ic_stat_motion"
  android:permission="android.permission.BIND_QUICK_SETTINGS_TILE">
  <intent-filter>
    <action android:name="android.service.quicksettings.action.QS_TILE"/>
  </intent-filter>
  <meta-data
    android:name="android.service.quicksettings.ACTIVE_TILE"
    android:value="true"/>
</service>
```

### Android 16 适配要点

| 规范项 | 处理方式 |
|--------|----------|
| 预测性返回手势 | `app.json` 中 `predictiveBackGestureEnabled: true` |
| 边缘到边缘 | Android 16 强制执行（无需配置）；UI 用 `react-native-safe-area-context` 处理安全区 |
| 前台服务类型 | `foregroundServiceType="specialUse"` + `PROPERTY_SPECIAL_USE_FGS_SUBTYPE`（Config Plugin 注入） |
| 16KB 页面对齐 | 本项目无自有 C/C++ 源码（`.so` 来自 RN/Expo 依赖）；`release.ps1` 用 `zipalign -c -P 16 -v 4` 实测校验产物，未对齐则中止发布 |
| 状态栏 | 各屏用 RN `StatusBar` 组件显式声明（`androidStatusBar` / `edgeToEdgeEnabled` 在新版 Expo 已失效，勿再使用） |

---

## 🚀 发布流程

### 📌 构建策略

**全部本地构建（Windows + Android SDK），不使用 GitHub Actions。**

| 项目 | 策略 |
|------|------|
| 构建环境 | 开发者本地 Windows + Android SDK |
| 本地构建 | `npx expo prebuild` + `gradlew assembleRelease`（`release.ps1` 一键完成） |
| 发布方式 | `gh release upload` / `gh release create` |
| 测试方式 | 用户下载 APK 真机测试 |
| CI/CD | **不使用** GitHub Actions（节省配额与 storage；`.github/` 已在 .gitignore 中屏蔽） |
| 前置检查 | `release.ps1` 构建前自动跑 `tsc --noEmit` 与 `tools/verify/run.sh`，失败即中止 |

理由：本项目是 Android 原生 + RN 混合，构建依赖本机 Android SDK + Gradle；发布频率低，
`release.ps1` 已经覆盖「版本号 → prebuild → 图标 → 构建 → 校验 → tag → 上传」全链路。

> v0.3.0 曾加入手动触发的 `android-release.yml`，v0.3.3 按「产物只走本地构建」约定移除；
> 若需要云端出包，先确认再重新引入，不要直接恢复旧文件。

**真机测试策略**：本地构建 APK → 上传 GitHub Release → 用户手机真机测试。

### 1. 一键发布到 GitHub

```powershell
# 完整流程：升级 patch 版本号 + prebuild + 构建 + 上传
.\release.ps1

# 升级次版本号
.\release.ps1 -BumpType minor

# 升级主版本号
.\release.ps1 -BumpType major

# 不升级版本号
.\release.ps1 -BumpType none

# 创建 draft release
.\release.ps1 -Draft

# 只上传已构建的 APK（跳过 prebuild + 构建）
.\release.ps1 -UploadOnly

# 自定义 release notes
.\release.ps1 -NotesFile .\custom-notes.md
```

**release.ps1 自动执行的流程**：
1. 检查环境（git 工作区是否干净）
2. 升级 `app.json` / `package.json` 版本号，按 `major*10000+minor*100+patch` 重算 `versionCode`
3. 在 `CHANGELOG.md` 添加新版本占位条目，提交版本号变更
4. **前置检查**：`tsc --noEmit` + `bash tools/verify/run.sh`，任一失败即中止（`-SkipChecks` 可跳过）
5. 执行 `npx expo prebuild --platform android --no-install --clean`（杜绝原生配置与 app.json 漂移）
6. 校验原生注入结果：`android/` 里不应有 `native/android` 之外的残留 `.kt`
7. 执行 `replace_icons.ps1` 替换图标
8. 执行 `gradlew assembleRelease` 构建 APK
9. 用 `aapt dump badging` 验证 APK 版本号
10. **16KB 页对齐校验**：`zipalign -c -P 16 -v 4`，未对齐即中止（Android 15+ 16KB 设备装不上）
11. 复制 APK 到根目录 `anti-motion-sickness-v<版本>.apk`（带版本号，便于区分当前包）
12. push main → 建/推 tag → 确保 Release 存在并按 CHANGELOG 小节更新正文 → 上传 APK
13. 输出 Release 下载链接

### 2. 真机测试步骤（用户）

1. 收到 Release 链接后访问：https://github.com/sctale/anti-motion-sickness/releases
2. 下载最新版本的 APK（`anti-motion-sickness-vX.Y.Z.apk`）
3. **首次安装**：需要允许"安装来自未知来源的应用"（首次安装需确认"安装此次更新"之类的系统提示）
4. 启动 App → 首页顶部是「开始之前」清单（悬浮窗 / 通知 / 后台常驻三行，逐项显示状态）；
   三项都完成后这块会自动收起，也可以点「暂不设置，先看看」
5. 点「允许显示在其他应用上层 → 去开启」→ 系统页选「允许」→ 返回 App，该行变成「已开启」
6. 首页「功能」里点「防晕圆点」→ 先看「预览 · 自检」舱：摇一摇手机，点应该随转向左右移、随加减速上下流
7. 点「开始显示」→ 标题右侧状态胶囊从「未显示」变成「显示中」
8. **观察**：圆点出现在屏幕**左右两侧**（各 8 个）；自动模式且手机静止时约 10 秒后会淡出，属预期
9. **摇晃手机**：左转右移 / 右转左移 / 加速下滑 / 刹车上滑
10. **切换到微信/浏览器**：圆点仍然显示，覆盖在其他 App 上
11. 可选：在「系统入口」点「添加到快捷设置面板」（Android 13+），或下拉通知栏用磁贴开关；
    点「允许后台常驻」并选「无限制」（部分国产 ROM 需要）
12. 「乘车检测」页打开「启动检测」→ 看置信度条与「已震动 N 次」；App 退到后台时检测会暂停
13. 测试完毕后通过 GitHub Issue 反馈问题

### 3. 用户反馈 → 修复 → 重新发布

1. 用户在 GitHub Issue 报告问题
2. 开发者修复代码 → 提交 → push
3. 运行 `.\release.ps1`（自动 bump 版本号 + 构建 + 上传）
4. 用户下载新版本 APK 真机测试

---

## 手动构建流程（备选）

如果 `release.ps1` 失败或需要更细的控制，可以手动执行：

### 1. Prebuild

```powershell
npx expo prebuild --platform android --no-install --clean
```

- **一律带上 `--clean`**（`release.ps1` 已内置）：不 clean 会复用旧的 `android/`，
  历史手改的配置长期滞留、与 `app.json` 悄悄漂移（实测踩过 `newArchEnabled` 停在 false 导致启动闪退，
  详见「常见问题」）。原生源码与构建规避项现在都由 Config Plugin 重新注入，clean 是安全的。
- 修改 `app.json` 或 `package.json` 后必须 prebuild 一次

**⚠️ 警告**：prebuild 会重置 `android/app/src/main/res/mipmap-*/ic_launcher*.webp` 为 Expo 默认图标，需要运行 `replace_icons.ps1` 恢复自定义图标。

### 2. 替换图标

```powershell
powershell -ExecutionPolicy Bypass -File replace_icons.ps1
```

### 3. 构建 Release APK

```powershell
cd android
.\gradlew assembleRelease
```

- **仅 JS 改动**：约 25 秒
- **Prebuild 增量后**：约 30-60 秒
- **Prebuild `--clean` 后**：约 3-4 分钟
- APK 输出路径：`android\app\build\outputs\apk\release\app-release.apk`

### 4. 验证版本号

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\build-tools\34.0.0\aapt.exe" dump badging "android\app\build\outputs\apk\release\app-release.apk" | Select-String "package"
```

**必须确认**：
- `versionName` 与 `app.json.expo.version` 一致
- `versionCode` 是 `major*10000 + minor*100 + patch`

### 5. 上传到 GitHub

```powershell
$env:APK = "android\app\build\outputs\apk\release\app-release.apk"
$env:VER = "v0.3.4"
# 产物名直接带版本号；gh 的资产名取自文件名，
# 不要用旧写法 "path#label"（PowerShell 传参下不生效，GitHub 上会变成裸文件名）
Copy-Item $env:APK ".\anti-motion-sickness-$env:VER.apk" -Force
git tag -a $env:VER -m $env:VER
git push origin main; git push origin $env:VER
& "C:\Program Files\GitHub CLI\gh.exe" release upload $env:VER ".\anti-motion-sickness-$env:VER.apk" --repo sctale/anti-motion-sickness --clobber
```

---

## 自动版本号同步

**单一数据源：`app.json.expo.version`**

- `release.ps1` 自动从 `app.json.expo.version` 同步到 `package.json` 和 `android.versionCode`
- 手动构建时，如果 prebuild 后版本号不对，需要修改 `android/app/build.gradle`：
  ```gradle
  versionCode 200
  versionName "0.2.0"
  ```

### 版本号规则

- 新功能 → 次版本号 +1（0.2.0 → 0.3.0）
- Bug 修复 → 修订号 +1（0.2.0 → 0.2.1）
- 破坏性更新 → 主版本号 +1（0.x.x → 1.0.0）
- versionCode 派生：`major*10000 + minor*100 + patch`

---

## 工具脚本

| 脚本 | 作用 |
|------|------|
| `release.ps1` | 一键发布到 GitHub Release（推荐入口） |
| `tools/icons/icon-mark.js` | **点阵母题的唯一几何**（`iconDotList` / `iconExtent` / `iconSvg`）。无 import、无 export：`render.mjs` 用 `new Function` 求值取函数，网页原型原样 `<script>` 注入 —— 一份定义，两边不可能长得不一样 |
| `tools/icons/render.mjs` | 设计稿即代码：按母题生成 `assets/*.png`（桌面/前景/背景/单色/启动页/favicon）+ `native/res/drawable/ic_stat_motion.xml`（通知栏与磁贴的单色矢量）+ 遮罩/尺寸/通知图标三张预览。`sharp` 已是 devDependency，直接 `node tools/icons/render.mjs` 即可，**不要再用 `--no-save` 装**（会被下次 install 剪掉）。改完必须重跑，发布脚本会查产物是否比母题旧 |
| `tools/verify/mark-sync.mjs` | 比对 `DotMatrixMark.tsx` 抄走的 6 项常数与后缘亮度，漂移即失败（已用负例验证过会报）。`release.ps1` 前置检查已接入 |
| `replace_icons.ps1` | 把 `assets/*.png` 转成各 dpi 的 webp 写入 `mipmap-*/`。每条转换先删旧产物、再校验退出码与文件大小，源 PNG 缺一个就报错退出 —— 不允许「静默转出一半」 |

> 所有脚本都使用 `$PSScriptRoot` 解析路径，可在任意位置调用。

---

## GitHub 工具链

### 1. gh CLI OAuth 登录（推荐，0 token）

```powershell
& "C:\Program Files\GitHub CLI\gh.exe" auth login --hostname github.com --git-protocol https --web
```

- 浏览器 OAuth 一次，本机 `gh` 永久有权限
- 撤销：`gh auth logout`

### 2. GitHub MCP 工具

适合 `create_or_update_file`、`push_files` 等细粒度操作。

### 3. GitHub PAT（紧急情况）

```powershell
$env:GH_TOKEN = "ghp_xxx"
& "C:\Program Files\GitHub CLI\gh.exe" release create ...
```

> ⚠️ 不要把 PAT 直接粘到聊天框——会进对话历史。优先走 `gh auth login`。

---

## 常见问题

### EBUSY: resource busy or locked

- 原因：Gradle daemon 或其他进程占用 `android/` 目录
- 解决：关闭占用进程，或直接运行 `npx expo prebuild --platform android`

### 圆点不移动（真机）

排障顺序（按发生概率）：

1. **自动模式**：默认开启，「自动模式」下车辆静止时圆点会淡出（这是预期行为）。先确认开关或先在真机上摇动/开车测试。
2. **传感器数据为空**：检查设备是否有 `TYPE_ROTATION_VECTOR` 与（`TYPE_LINEAR_ACCELERATION` 或 `TYPE_ACCELEROMETER`）；服务会打印/降级处理。
3. **启动后立即停止**：`OverlayService.isRunning` 为 false —— 检查悬浮窗权限是否被撤销、通知权限与国产 ROM 的后台限制。
4. **方向不对**：先跑 `bash tools/verify/run.sh` 验证算法（无需真机）；再确认手机不是「屏幕朝上平放且顶部朝向乘客」这类反直觉姿态。
5. **辅助手段**：`adb shell dumpsys activity services <包名>` 确认服务存活；`adb logcat | grep Overlay` 查看异常。

### 圆点不显示在其他 App 上方

- 必须在系统设置中开启"显示在其他应用上层"
- 部分国产 ROM（小米 MIUI、华为 EMUI）需要在权限管理中额外开启
- 检查 `Settings.canDrawOverlays(context)` 是否返回 true

### APK 图标没改

- 原因：`assets/icon.png` 改了但 `android/app/src/main/res/mipmap-*/ic_launcher*.webp` 没更新
- 解决：运行 `powershell -ExecutionPolicy Bypass -File replace_icons.ps1`（失败会以非零码退出，`release.ps1` 因此中止发布，不再告警继续）
- **通知栏 / 磁贴图标是另一条链路**：`native/res/drawable/ic_stat_motion.xml`（由 render.mjs 生成）
  由 Config Plugin 复制进 `android/.../res/drawable/`。桌面图标换过而通知栏/磁贴仍是模板符号，就是这条没跑；
  `release.ps1` 会比对两者 SHA256 是否一致。
- **Android 13+ 主题图标变成纯色块**：`ic_launcher_monochrome.webp` 必须带 alpha。曾经 `replace_icons.ps1` 的 `-Gray`
  用了 `format=gray`（无 alpha 的像素格式），转出来是不透明三通道纯黑 —— 主题图标按 alpha 着色的结果就是整块纯色。
  现在只做缩放、保留源 PNG 的 alpha，并由 `tools/verify/icon-assets.mjs` 断言（挂在 replace_icons 末尾，失败即中止）。

### APK 版本号不对

- 原因：忘了用 `app.json.expo.version` 自动同步
- 解决：改 `app.json.expo.version` → prebuild → 验证 `aapt dump badging` → 用 `gh release upload --clobber` 覆盖

### App 启动崩溃

- 检查 `MainApplication.kt` 中 `SoLoader.init(this, false)` 是否正确
- 检查 `AndroidManifest.xml` 是否声明了所有权限和服务
- 检查 `OverlayPackage` 是否在 `MainApplication` 中注册
- 真机可以用 `adb logcat` 抓 stacktrace（开发机调试用）

### 改了 app.json 或 Config Plugin，产物里却没变

这是本项目栽过两次的那类错误（v0.3.11 的启动页 logo、v0.3.16 的桌面名字）：
配置写了、日志打了「已替换」，但 APK 里还是旧的，于是 CHANGELOG 把没生效的修复当成已完成发出去。

- **Expo 56 的模板资源写在所有 Config Plugin 之后**：在插件里改 `android/app/src/main/res/values/strings.xml`
  的 `app_name` 会被写回工程 slug（实测：插件确实执行并写入成功）。桌面显示名因此由
  `release.ps1` 在 **prebuild 之后**按 `app.json` 的 `android.applicationName` 重写。
- **正确做法是在产物上断言，而不是在配置上打日志**：
  `release.ps1` 步骤 7 现在会拿 `aapt dump badging` 的 `application-label` 与期望值比对，
  不一致直接中止发布并打印实际值。图标同理用 `aapt2 dump resources` 解出真实文件来看。

### 磁贴点了没反应 / 状态不变

- `getQsTile()` 与 `tile.updateTile()` **只在 `onStartListening()`～`onStopListening()` 这段窗口里有效**，
  面板一收就结束。所以「点击后 `postDelayed(600ms)` 再刷一次」在真机上等于没刷：
  那时 `qsTile` 已是 null，磁贴保持旧状态，用户只会再点一次 —— 这就是「不好用」的根因。
- 正确做法：点击后**立刻**在监听窗口内写一次预期状态，再调
  `TileService.requestListeningState(context, ComponentName(...))`（静态，API 24+）请 SystemUI
  重新进入监听窗口，异步结果由 `onStartListening()` 落回磁贴。
- 别写 `requestListeningContents()` —— 本机 `android-36/android.jar` 里 `TileService` **没有这个方法**
  （javap 实测），能用的静态入口只有 `requestListeningState`。
- 清单里同时声明 `ACTIVE_TILE` 与 `TOGGLEABLE_TILE`（后者 Android 13+，告诉系统这是开关型磁贴）。

### 点图标就闪退（原生配置与 app.json 漂移）

- 现象：APK 装得上、图标在、点开就没了，连一屏错误都看不到。
- 根因（本项目实测）：`android/` 被 prebuild 复用，`gradle.properties` 里留着旧的
  `newArchEnabled=false`，而 `app.json` 写的是 `true`。RN 0.85 已不支持旧架构，
  以旧架构启动新运行时会在启动期崩。同类残留还有 `edgeToEdgeEnabled`、
  指向已删除目录的 `org.gradle.projectcachedir`、手写的 `android.ndkVersion`。
- 判定方法（不用真机就能看出来）：

```bash
grep -nE "newArchEnabled|edgeToEdge|projectcachedir" android/gradle.properties
# 与 app.json 不一致 → 就是这个坑
```

- 解决：`npx expo prebuild --platform android --no-install --clean`（`release.ps1` 已默认带上）。
  本机需要的 `kotlin.daemon.enabled=false` 与项目内 `projectcachedir` 已收进
  `withLocalBuildWorkarounds`，clean 后会自动重新注入，不会再丢。
- 兜底：万一还有别的启动崩溃，`CrashCapture` 会把上次的堆栈显示在首页，
  截图发 Issue 即可定位（不要再靠「闪退」两个字猜）。

### npx 报「"node" 不是内部或外部命令 / Cannot find module …npm-prefix.js」

PATH 里若有一个与真正 nodejs 安装目录同名、却只剩 `node_modules` 的目录排在前面，
npm 自带的 `npx.cmd` 会先找自己 `%~dp0\node.exe`、找不到才退回 PATH，于是看起来像「node 没装」，
实际打断的是 prebuild 那一步（v0.3.12 首次发布就断在这里）。

`release.ps1` 步骤 1 已加守卫：比较 `node` 与 `npx` 各自所在目录，
若 npx 那个目录里没有 `node.exe`，就把 node 的目录提到 PATH 最前并告警。
验证方式（可复现）：把一份 `npx.cmd` 复制到一个没有 `node.exe` 的目录并置于 PATH 首位 ——
不打守卫会失败，打完守卫 `npx --version` 正常。

排查这类问题时**别只看 `node -v`**：`node` 能跑不代表 `npx` 用的是同一个 node。

### 含中文的 .ps1 在 Windows PowerShell 5.1 下解析失败

- 现象：`powershell -File release.ps1` 报一串「表达式或语句中包含意外的标记」，行号指向中文字符串附近
- 根因：文件是 **UTF-8 无 BOM**。PS 5.1 对无 BOM 文件按 ANSI(GBK) 解码，UTF-8 中文被切碎后
  会把字符串字面量截断，脚本连语法都过不了（PowerShell 7 默认 UTF-8，所以「换台机器就好了」）
- 解决：所有含中文的 `.ps1` 一律存 **UTF-8 with BOM**；改完用语法解析自证，不用真跑：

```powershell
$t=$null; $e=$null
[System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path release.ps1),[ref]$t,[ref]$e) | Out-Null
$e.Count   # 必须是 0
```

- 反过来，`app.json` / `package.json` 这类 JSON **不能**带 BOM（Expo 解析会报错），
  所以 `release.ps1` 写回 JSON 用的是无 BOM UTF-8（`Write-Utf8NoBom`）。

### PowerShell 不支持 HEREDOC

- 不要使用 `$(cat <<'EOF' ... EOF)` 语法
- 使用简单的单行 commit message，或用 `-m` 参数直接写

### gh CLI 路径

- 正确路径：`C:\Program Files\GitHub CLI\gh.exe`
- 系统 PATH 中的 `gh` 可能指向错误的脚本

### release.ps1 推送失败

- 检查 git 是否有未解决的冲突
- 检查 `gh auth status` 是否已认证
- 检查 `versionCode` 是否与 `versionName` 一致

---

## 快速参考

```powershell
# ===== 推荐：完整发布 =====
.\release.ps1                              # patch 升级
.\release.ps1 -BumpType minor             # minor 升级
.\release.ps1 -BumpType none -UploadOnly  # 只重传当前版本

# ===== 手动分步 =====
npx expo prebuild --platform android --no-install --clean
powershell -ExecutionPolicy Bypass -File replace_icons.ps1
cd android; .\gradlew assembleRelease
& "$env:LOCALAPPDATA\Android\Sdk\build-tools\34.0.0\aapt.exe" dump badging android\app\build\outputs\apk\release\app-release.apk | Select-String "package"

# ===== 算法验证（无需真机，改算法后必跑）=====
bash tools/verify/run.sh

# ===== GitHub Actions 出包：本项目不使用，全部走 .\release.ps1 =====

# ===== Git 常用 =====
git add <files>
git commit -m "feat/fix/docs: 中文描述"
git push origin main
git tag -a v0.2.1 -m v0.2.1
git push origin v0.2.1

# ===== gh Release =====
# 创建 release（正文取自 CHANGELOG 对应版本小节，不要再用 release_notes.md）
& "C:\Program Files\GitHub CLI\gh.exe" release create v0.3.4 `
  ".\anti-motion-sickness-v0.3.4.apk" `
  --repo sctale/anti-motion-sickness `
  --title "v0.3.4" `
  --notes-file "$env:TEMP\anti-motion-sickness-v0.3.4-notes.md"

# 覆盖 release APK
& "C:\Program Files\GitHub CLI\gh.exe" release upload v0.3.4 `
  .\anti-motion-sickness-v0.3.4.apk `
  --repo sctale/anti-motion-sickness --clobber

# 删除 release
& "C:\Program Files\GitHub CLI\gh.exe" release delete v0.2.1 --repo sctale/anti-motion-sickness --cleanup-tag --yes
```

---

## 目录约定

### 包含在 GitHub 中的文件

```
AGENTS.md                  # 本文档
README.md                  # 项目说明
CHANGELOG.md               # 版本历史
package.json               # npm 依赖
app.json                   # Expo 配置
tsconfig.json              # TypeScript 配置
index.ts                   # 入口
App.tsx                    # 主组件
src/                       # 所有 RN 代码
native/android/            # 原生 Kotlin 源码（17 个文件，必须入库）⭐
plugins/                   # Config Plugin（prebuild 注入原生层）⭐
tools/verify/              # 算法验证台（JVM 运行，无需真机）
assets/                    # 图标资源（源文件由 tools/icons/render.mjs 生成）
release.ps1                # 一键发布脚本
replace_icons.ps1          # 图标替换（PNG → android mipmap）
LICENSE                    # MIT
```

### 不包含在 GitHub 中的文件（.gitignore）

```
node_modules/              # npm 包
/android/                  # Expo prebuild 产物（根锚定，勿写成 android/，否则会误吞 native/android）
.github/                   # 不使用 GitHub Actions
.gradle-cache/             # Gradle 缓存
.expo/                     # Expo 缓存
dist/, web-build/          # 构建输出
*.apk, *.aab, *.ipa        # 二进制包
*.log                      # 日志
*.tsbuildinfo              # TS 缓存
.claude/                   # Claude 配置
CLAUDE.md                  # Claude 文档
AGENTS - 副本.md           # 其他项目副本
AGENTS*.md                 # 防止意外添加其他 AGENTS 文件（!AGENTS.md 保留根文件）
anti-car-sickness-refer/   # 参考资料（不发布）
encode-image.ps1           # 旧脚本
run-mmx.bat                # 旧批处理
release_notes.md           # 发布说明
```

---

## 联系方式

- GitHub: https://github.com/sctale
- 项目仓库: https://github.com/sctale/anti-motion-sickness
- Issue: https://github.com/sctale/anti-motion-sickness/issues
