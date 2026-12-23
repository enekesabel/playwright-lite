# Changelog

## [0.11.0](https://github.com/enekesabel/playwright-lite/compare/v0.10.1...v0.11.0) (2026-12-23)


### ⚠ BREAKING CHANGES

* throw when a drag leaves a slider where it was pressed ([#359](https://github.com/enekesabel/playwright-lite/issues/359))
* use Playwright's default timeouts ([#341](https://github.com/enekesabel/playwright-lite/issues/341))
* throw when a click cannot move a slider or pick an option ([#340](https://github.com/enekesabel/playwright-lite/issues/340))

### Bug Fixes

* close dialogs and popovers on Escape and outside clicks ([#343](https://github.com/enekesabel/playwright-lite/issues/343)) ([28bcff2](https://github.com/enekesabel/playwright-lite/commit/28bcff2822cd9e772410fbfd2940438c65d977a4))
* deliver both of two clicks at once on a very deep page ([#348](https://github.com/enekesabel/playwright-lite/issues/348)) ([1cfe0af](https://github.com/enekesabel/playwright-lite/commit/1cfe0af22e5d218fbba1b35b51135848c4fe6d80))
* end a pending goto() when the page closes ([#346](https://github.com/enekesabel/playwright-lite/issues/346)) ([3c3081a](https://github.com/enekesabel/playwright-lite/commit/3c3081ae0f93e470896bef037f7368950f12266b))
* finish a double-click when the first click replaces the element ([#345](https://github.com/enekesabel/playwright-lite/issues/345)) ([f8dd7c1](https://github.com/enekesabel/playwright-lite/commit/f8dd7c16c2ef7fbba26a29c8a89104ff45f56aa5))
* follow links and open summaries from the keyboard ([#342](https://github.com/enekesabel/playwright-lite/issues/342)) ([0d3bbfb](https://github.com/enekesabel/playwright-lite/commit/0d3bbfb1d8f852911ee68453a4661000062db98c))
* insert typed text once in WebKit ([#331](https://github.com/enekesabel/playwright-lite/issues/331)) ([89dff55](https://github.com/enekesabel/playwright-lite/commit/89dff556d1ae8dce66739a9702270206e057f8ea))
* keep exposed functions off the global Playwright needs, so both work on one page ([#362](https://github.com/enekesabel/playwright-lite/issues/362)) ([8448b2d](https://github.com/enekesabel/playwright-lite/commit/8448b2d59e3d0af9ece9b1b01a104bf9c253885e))
* keep pointer capture until the last mouse button is up ([#353](https://github.com/enekesabel/playwright-lite/issues/353)) ([64ae539](https://github.com/enekesabel/playwright-lite/commit/64ae53962c29f54ba8e283b7fc415a8e5a10f626))
* keep snapshot refs when a selector setting changes ([#349](https://github.com/enekesabel/playwright-lite/issues/349)) ([72852f5](https://github.com/enekesabel/playwright-lite/commit/72852f5aa56626aba2154bd8ae3c0bf62a75dbdd))
* keep the message of an error thrown in evaluate() in Firefox and WebKit ([#354](https://github.com/enekesabel/playwright-lite/issues/354)) ([3dbe201](https://github.com/enekesabel/playwright-lite/commit/3dbe20147c881088aba9f7ca606f06748b0eddba))
* leave the element another page of the document hovers ([#352](https://github.com/enekesabel/playwright-lite/issues/352)) ([5d58f47](https://github.com/enekesabel/playwright-lite/commit/5d58f4793542aaa0defca53451f20f719b7cee0d))
* let a page's own default timeouts beat the createPage timeout options ([#328](https://github.com/enekesabel/playwright-lite/issues/328)) ([b81e5f8](https://github.com/enekesabel/playwright-lite/commit/b81e5f8f97f36c08b0757e867653ab0e68cfa9f6)), closes [#321](https://github.com/enekesabel/playwright-lite/issues/321)
* let the browser edit a filled text field ([#332](https://github.com/enekesabel/playwright-lite/issues/332)) ([61386ed](https://github.com/enekesabel/playwright-lite/commit/61386ed1af0b3fe5babef2e06eb37778792baee9))
* put the caret where a click lands ([#338](https://github.com/enekesabel/playwright-lite/issues/338)) ([c01aafa](https://github.com/enekesabel/playwright-lite/commit/c01aafacf8e079df87b47f0bdbf093313c900f55))
* report network events in order when a listener causes another one ([#347](https://github.com/enekesabel/playwright-lite/issues/347)) ([5f057c8](https://github.com/enekesabel/playwright-lite/commit/5f057c8d7f9e8aa2458ac43b0d68870e1e5bbe88))
* report where a console call was made in Firefox and WebKit ([#356](https://github.com/enekesabel/playwright-lite/issues/356)) ([16f23df](https://github.com/enekesabel/playwright-lite/commit/16f23df82ffbd4e41fc733cc6fd70a55a4596e37))
* send pointerdown when a held mouse button is pressed again ([#351](https://github.com/enekesabel/playwright-lite/issues/351)) ([90781e6](https://github.com/enekesabel/playwright-lite/commit/90781e67ec9d5b3d15d250b6c01fd22200c6d0e1))
* snapshot the page once when an assertion fails ([#335](https://github.com/enekesabel/playwright-lite/issues/335)) ([473def2](https://github.com/enekesabel/playwright-lite/commit/473def28b9335e8412bbb8a769b4201971b3acf1))
* start a new paragraph on Enter in rich text ([#333](https://github.com/enekesabel/playwright-lite/issues/333)) ([f66eaf9](https://github.com/enekesabel/playwright-lite/commit/f66eaf91b86338dc687864b1f3dd561ffa9b5348))
* start every timeout error with the API name of the call ([#329](https://github.com/enekesabel/playwright-lite/issues/329)) ([d1bac17](https://github.com/enekesabel/playwright-lite/commit/d1bac17c3bcda7fb0ff4c928f2986d4b6c6c4684))
* stop canceled downloads and cap the response bodies kept ([#339](https://github.com/enekesabel/playwright-lite/issues/339)) ([99a7b11](https://github.com/enekesabel/playwright-lite/commit/99a7b11c7c3721ac69384a95098c2fa826fbc27c))
* stop scrolling the page in Firefox for a target already in view ([#355](https://github.com/enekesabel/playwright-lite/issues/355)) ([5b6c083](https://github.com/enekesabel/playwright-lite/commit/5b6c0839f908bfc7bf392baa2dcf7d2b04e4a7d7))
* submit a form on Enter through its submit button ([#334](https://github.com/enekesabel/playwright-lite/issues/334)) ([04bc894](https://github.com/enekesabel/playwright-lite/commit/04bc894d088435fe0385778a8ce03398a11e7a5b))
* take a screenshot with a masked video in WebKit ([#357](https://github.com/enekesabel/playwright-lite/issues/357)) ([447a5c7](https://github.com/enekesabel/playwright-lite/commit/447a5c7afd030e02d3607e3c5a0077ab75b3cac4))
* throw when a click cannot move a slider or pick an option ([#340](https://github.com/enekesabel/playwright-lite/issues/340)) ([4356c5b](https://github.com/enekesabel/playwright-lite/commit/4356c5b98bed86d1b717f0e5997b080eaa5c57cb))
* throw when a drag leaves a slider where it was pressed ([#359](https://github.com/enekesabel/playwright-lite/issues/359)) ([b027bb6](https://github.com/enekesabel/playwright-lite/commit/b027bb6959b11420624d25905535e957e5095e9a))
* undo a replacement of page functions that fails halfway ([#350](https://github.com/enekesabel/playwright-lite/issues/350)) ([09be407](https://github.com/enekesabel/playwright-lite/commit/09be4072b7580a89ad908b59ebcd67d1cda4e979))
* use Playwright's default timeouts ([#341](https://github.com/enekesabel/playwright-lite/issues/341)) ([d186229](https://github.com/enekesabel/playwright-lite/commit/d18622936846e4d5890ac6160154cf31db4c15e3))

## [0.10.1](https://github.com/enekesabel/playwright-lite/compare/v0.10.0...v0.10.1) (2026-12-17)


### Features

* support page.webmcp in the current document ([#320](https://github.com/enekesabel/playwright-lite/issues/320)) ([c3a62bf](https://github.com/enekesabel/playwright-lite/commit/c3a62bfd1852e12513db7c4cac53e2208a408bbe))


### Bug Fixes

* deliver every click when several clicks on one element run at once ([#317](https://github.com/enekesabel/playwright-lite/issues/317)) ([b58eacb](https://github.com/enekesabel/playwright-lite/commit/b58eacb693ace164d2e5c4b84e8b8b3141147dc3))
* keep ARIA refs unique when the package is loaded twice in one document ([#314](https://github.com/enekesabel/playwright-lite/issues/314)) ([9134756](https://github.com/enekesabel/playwright-lite/commit/91347568ed03d7bb08716c18f61d50eaef88b7f4))
* keep highlights per page and remove them when the page closes ([#318](https://github.com/enekesabel/playwright-lite/issues/318)) ([442f020](https://github.com/enekesabel/playwright-lite/commit/442f0205f3440e4baee6da3989c42f6669c79c1f))
* report each console and network call once after resubscribing over a page wrapper ([#315](https://github.com/enekesabel/playwright-lite/issues/315)) ([2e129c0](https://github.com/enekesabel/playwright-lite/commit/2e129c063c9be8cb280090a2264a62339f2fdb55))

## [0.10.0](https://github.com/enekesabel/playwright-lite/compare/v0.9.4...v0.10.0) (2026-12-14)


### Features

* add JSON snapshots, locator scopes and dialog closure events ([#308](https://github.com/enekesabel/playwright-lite/issues/308)) ([2f6f394](https://github.com/enekesabel/playwright-lite/commit/2f6f394e56094ec7c451da5c825045de2eadb770))
* support ARIA references and align visibility with Playwright 1.64.1 ([#305](https://github.com/enekesabel/playwright-lite/issues/305)) ([616e765](https://github.com/enekesabel/playwright-lite/commit/616e765441ae8116c5ce808d347abc27dddd93c5))


### Bug Fixes

* align evaluation and clipped clicks with Playwright 1.66.0 ([#307](https://github.com/enekesabel/playwright-lite/issues/307)) ([6a3ae8f](https://github.com/enekesabel/playwright-lite/commit/6a3ae8ff61203cc49da41befed71309c3280ddb7))
* align highlights and assertion logs with Playwright 1.63.0 ([#304](https://github.com/enekesabel/playwright-lite/issues/304)) ([17c4ed2](https://github.com/enekesabel/playwright-lite/commit/17c4ed2c8f9b5fc890904af4ceec29a8835cd9b1))
* follow Playwright 1.65.2 for inert elements, fills and evaluation ([#306](https://github.com/enekesabel/playwright-lite/issues/306)) ([2902b4e](https://github.com/enekesabel/playwright-lite/commit/2902b4e3eae6c00a385332412e2daade622726d3))

## [0.9.4](https://github.com/enekesabel/playwright-lite/compare/v0.9.3...v0.9.4) (2026-10-26)


### Bug Fixes

* bump SnapDOM to 3.4.0, which embeds fonts whose family name contains "__" ([#303](https://github.com/enekesabel/playwright-lite/issues/303)) ([747b819](https://github.com/enekesabel/playwright-lite/commit/747b819b469db24cd11055b49b15b466cb7a3822))
* dispatch each pointer input and key in one browser task ([#298](https://github.com/enekesabel/playwright-lite/issues/298)) ([7f1bc4a](https://github.com/enekesabel/playwright-lite/commit/7f1bc4acc0cd377d42d8b920067d70c8d2803da9))
* listen on a MessagePort that is not the window's EventTarget ([#300](https://github.com/enekesabel/playwright-lite/issues/300)) ([894eb64](https://github.com/enekesabel/playwright-lite/commit/894eb64c78641e02b7efcd8279781321b138d386))

## [0.9.3](https://github.com/enekesabel/playwright-lite/compare/v0.9.2...v0.9.3) (2026-10-20)


### Bug Fixes

* time out a cut-off stability check plainly and send pointer input whole ([#295](https://github.com/enekesabel/playwright-lite/issues/295)) ([98f4f90](https://github.com/enekesabel/playwright-lite/commit/98f4f90a7ff87da00d5b441aa3ebfb909529d689))

## [0.9.2](https://github.com/enekesabel/playwright-lite/compare/v0.9.1...v0.9.2) (2026-10-17)


### Bug Fixes

* call a function selector engine as it is, without eval ([#293](https://github.com/enekesabel/playwright-lite/issues/293)) ([1628182](https://github.com/enekesabel/playwright-lite/commit/162818201ffa4b02b08cfa3ea1dd6376099481c4))
* fill a contenteditable through Keyboard.insertText ([#291](https://github.com/enekesabel/playwright-lite/issues/291)) ([c30cf50](https://github.com/enekesabel/playwright-lite/commit/c30cf508c71f650a24a37ec261f088705777972d))

## [0.9.1](https://github.com/enekesabel/playwright-lite/compare/v0.9.0...v0.9.1) (2026-10-05)


### Bug Fixes

* keep actions and waits at foreground pace in a hidden tab ([#287](https://github.com/enekesabel/playwright-lite/issues/287)) ([19f7ced](https://github.com/enekesabel/playwright-lite/commit/19f7ced0206b538f9bbeb07f04302eba29cc6b4e))

## [0.9.0](https://github.com/enekesabel/playwright-lite/compare/v0.8.0...v0.9.0) (2026-10-04)


### Features

* add elementHandle.tap on the tap pipeline ([#283](https://github.com/enekesabel/playwright-lite/issues/283)) ([3210d64](https://github.com/enekesabel/playwright-lite/commit/3210d64747dd5fb2382e37bd0cfeb899967c387e))
* add headersArray, allHeaders and headerValues to Request and Response ([#280](https://github.com/enekesabel/playwright-lite/issues/280)) ([70a70c3](https://github.com/enekesabel/playwright-lite/commit/70a70c3090064ae8e00ee252d722e492f8231d80))
* add locator.normalize on the pinned selector generator ([#277](https://github.com/enekesabel/playwright-lite/issues/277)) ([f3c93f5](https://github.com/enekesabel/playwright-lite/commit/f3c93f542ac703201918a5cce5f6f287831f0075))
* add selectors.setTestIdAttribute ([#282](https://github.com/enekesabel/playwright-lite/issues/282)) ([b71ff08](https://github.com/enekesabel/playwright-lite/commit/b71ff088eaec3f51a05fd8cb382480ff09e247c4))
* throw synchronously from toHaveRole for a non-string role ([#279](https://github.com/enekesabel/playwright-lite/issues/279)) ([eb52125](https://github.com/enekesabel/playwright-lite/commit/eb521252a47707a449ef7135fe03b53cc1814e95))


### Bug Fixes

* resolve goto when the page's router keeps the navigation in the document ([#285](https://github.com/enekesabel/playwright-lite/issues/285)) ([3e6eb84](https://github.com/enekesabel/playwright-lite/commit/3e6eb84bdd8a575225f0551fd2bb4dca644e9927)), closes [#284](https://github.com/enekesabel/playwright-lite/issues/284)
* throw toContainClass RegExp arguments synchronously ([#281](https://github.com/enekesabel/playwright-lite/issues/281)) ([30744d3](https://github.com/enekesabel/playwright-lite/commit/30744d3c2dbd10d55d260e5b61f07e0bfe5ecad2))

## [0.8.0](https://github.com/enekesabel/playwright-lite/compare/v0.7.0...v0.8.0) (2026-10-02)


### Features

* capture elements with Locator.screenshot and ElementHandle.screenshot ([#265](https://github.com/enekesabel/playwright-lite/issues/265)) ([ac2b585](https://github.com/enekesabel/playwright-lite/commit/ac2b585df73e1464c0f6e2fc625fbb87a5bfe64e))
* capture the full page and clipped regions with Page.screenshot ([#264](https://github.com/enekesabel/playwright-lite/issues/264)) ([c94eb29](https://github.com/enekesabel/playwright-lite/commit/c94eb299c9ca89ad2d3ab26559f22cad198c5be2))
* capture viewport screenshots with Page.screenshot ([#262](https://github.com/enekesabel/playwright-lite/issues/262)) ([c570dcf](https://github.com/enekesabel/playwright-lite/commit/c570dcf47e2523e2e7bdbf7707c78fff027f9285))
* emulate explicit pointer capture for the mouse and taps ([#263](https://github.com/enekesabel/playwright-lite/issues/263)) ([266b6d1](https://github.com/enekesabel/playwright-lite/commit/266b6d18f9b404cd564343843343f3a11994541e))
* mask elements and apply temporary styles in screenshots ([#268](https://github.com/enekesabel/playwright-lite/issues/268)) ([9f8acd4](https://github.com/enekesabel/playwright-lite/commit/9f8acd4726bfae276ce5ecfd45d5768a8bc69f32))


### Bug Fixes

* capture screenshots after the page deletes or replaces a kept global ([#274](https://github.com/enekesabel/playwright-lite/issues/274)) ([8579d7f](https://github.com/enekesabel/playwright-lite/commit/8579d7faa85c0bc51ed79a0ffe883a85b29faac8))
* deliver input inside closed shadow roots an action has targeted ([#267](https://github.com/enekesabel/playwright-lite/issues/267)) ([d146d61](https://github.com/enekesabel/playwright-lite/commit/d146d61607bf4b225e03527d94c74d7a9c4425cd))
* render animated values in screenshots instead of the author's base value ([#276](https://github.com/enekesabel/playwright-lite/issues/276)) ([37ec26b](https://github.com/enekesabel/playwright-lite/commit/37ec26b5f9f2c2c293b2ccc0badb8f32aa48d716))
* send no click once the pressed element was removed or moved ([#271](https://github.com/enekesabel/playwright-lite/issues/271)) ([dfddbfb](https://github.com/enekesabel/playwright-lite/commit/dfddbfb2d9c45603c1ed56b8c7b0452dc9cb2fe0))

## [0.7.0](https://github.com/enekesabel/playwright-lite/compare/v0.6.0...v0.7.0) (2026-09-27)


### Features

* add synthetic tap on touch-capable pages ([#246](https://github.com/enekesabel/playwright-lite/issues/246)) ([5b0bb08](https://github.com/enekesabel/playwright-lite/commit/5b0bb082348a5c920e5cbcbabb0f5b2e1d660cd9))
* drag and drop with a synthetic pointer ([#248](https://github.com/enekesabel/playwright-lite/issues/248)) ([04219ce](https://github.com/enekesabel/playwright-lite/commit/04219ce5ac1047989385979b4f88d8053a5c33f8))


### Bug Fixes

* fire textInput from insertText like Chromium ([#244](https://github.com/enekesabel/playwright-lite/issues/244)) ([9ce2497](https://github.com/enekesabel/playwright-lite/commit/9ce2497c307c2204a8260fb2190f599c6e508cfb))
* update React controlled inputs on fill ([#242](https://github.com/enekesabel/playwright-lite/issues/242)) ([2048f6d](https://github.com/enekesabel/playwright-lite/commit/2048f6d476cf469e11f2687c58b11bb4ab008819))
* wait without a limit when an assertion's timeout is 0 ([#245](https://github.com/enekesabel/playwright-lite/issues/245)) ([fc9737b](https://github.com/enekesabel/playwright-lite/commit/fc9737b3a6dd0b66de43afbbe701b96cf76a10b9))

## [0.6.0](https://github.com/enekesabel/playwright-lite/compare/v0.5.0...v0.6.0) (2026-09-26)


### Features

* add expect(page).toMatchAriaSnapshot and follow the pinned inline matcher ([#228](https://github.com/enekesabel/playwright-lite/issues/228)) ([41f7a64](https://github.com/enekesabel/playwright-lite/commit/41f7a64858b9f5b526a1ce539ba06be3c50d88af))
* add page.mouse on the pointer that click and hover share ([#221](https://github.com/enekesabel/playwright-lite/issues/221)) ([59125f8](https://github.com/enekesabel/playwright-lite/commit/59125f8780abd5fc3a104573252a38d0055f998f))
* add page.viewportSize; record emulateMedia and popup as out of scope ([#225](https://github.com/enekesabel/playwright-lite/issues/225)) ([b70ceff](https://github.com/enekesabel/playwright-lite/commit/b70ceff0162c71e534db66586dcdbc16e8838cb0))
* add same-document goBack, goForward and reload ([#174](https://github.com/enekesabel/playwright-lite/issues/174)) ([503ad6f](https://github.com/enekesabel/playwright-lite/commit/503ad6f17968e1f2168cadc720b21d95f7de15b1))
* add the filechooser event and FileChooser over intercepted file inputs ([#234](https://github.com/enekesabel/playwright-lite/issues/234)) ([fb9594f](https://github.com/enekesabel/playwright-lite/commit/fb9594f2b39b9307d51f041d06e3a0803648ed4e))
* close() disposes the page instance; isClosed() and asyncDispose follow ([#216](https://github.com/enekesabel/playwright-lite/issues/216)) ([783a0a2](https://github.com/enekesabel/playwright-lite/commit/783a0a27ba66a0cf9646b429cd32c2dc2dd27c6b))
* register custom selector engines with selectors.register ([#218](https://github.com/enekesabel/playwright-lite/issues/218)) ([e54f482](https://github.com/enekesabel/playwright-lite/commit/e54f482b900be7c16d0f981c7e2896f3cc5547c3))
* resolve waitForNavigation for same-document navigations ([#177](https://github.com/enekesabel/playwright-lite/issues/177)) ([acf9141](https://github.com/enekesabel/playwright-lite/commit/acf9141932ad8aa8f49e9c3ebbc0a10e1c157c57))
* run locator handlers before actions and assertions ([#212](https://github.com/enekesabel/playwright-lite/issues/212)) ([e4ef4eb](https://github.com/enekesabel/playwright-lite/commit/e4ef4eb4112a16bbd3f4c48c49635904c12bb859))


### Bug Fixes

* collapse call logs and report pre-match expect errors like Playwright ([#236](https://github.com/enekesabel/playwright-lite/issues/236)) ([6ff953f](https://github.com/enekesabel/playwright-lite/commit/6ff953f47834efe6e773864419817395cc77f5fd))
* derive Locator description() and toString() from the selector ([#169](https://github.com/enekesabel/playwright-lite/issues/169)) ([47d4322](https://github.com/enekesabel/playwright-lite/commit/47d4322d1dec6a648b85f2cf4283e02d268a7a40))
* honour strict in ElementHandle.waitForSelector ([#165](https://github.com/enekesabel/playwright-lite/issues/165)) ([da8ffc7](https://github.com/enekesabel/playwright-lite/commit/da8ffc73f0f2eb1ab8aba4a3b7dfbff931a2f3be))
* import the page globals locatorHandlers reads ([#230](https://github.com/enekesabel/playwright-lite/issues/230)) ([bcce3eb](https://github.com/enekesabel/playwright-lite/commit/bcce3eb8ef08a1bf77ffd48d9c2f7107b30253cb))
* infer the MIME type of in-memory file payloads ([#167](https://github.com/enekesabel/playwright-lite/issues/167)) ([04cf8d6](https://github.com/enekesabel/playwright-lite/commit/04cf8d6751a4db47dbbeaa63179c31dde61926bb))
* insert no key text into file and other non-text inputs ([#237](https://github.com/enekesabel/playwright-lite/issues/237)) ([b613aeb](https://github.com/enekesabel/playwright-lite/commit/b613aebb8b272b4f4d99c91b2265c199d75a7134))
* keep the builtins the adapter reads when the page deletes or replaces them ([#219](https://github.com/enekesabel/playwright-lite/issues/219)) ([e656d87](https://github.com/enekesabel/playwright-lite/commit/e656d878db31e02db65c73c72c04da54c2fe2653))
* match Playwright's expect locator and abort failure text ([#196](https://github.com/enekesabel/playwright-lite/issues/196)) ([f627ab7](https://github.com/enekesabel/playwright-lite/commit/f627ab730c3efa0a653c74f3815c8d90b9cec0ed))
* reject evaluate results deeper than Chromium's protocol accepts ([#233](https://github.com/enekesabel/playwright-lite/issues/233)) ([67eae30](https://github.com/enekesabel/playwright-lite/commit/67eae3081a7759d0527543f0b34bc0debaf150f2))
* report an already-aborted assertion without a call log ([#213](https://github.com/enekesabel/playwright-lite/issues/213)) ([308bbcf](https://github.com/enekesabel/playwright-lite/commit/308bbcf73895e6601d813fad379d71076cab3714))
* use pinned error text for selector queries and waitForSelector options ([#227](https://github.com/enekesabel/playwright-lite/issues/227)) ([4dd7e0f](https://github.com/enekesabel/playwright-lite/commit/4dd7e0f740ebc7d6f80205cafa9dd0b08160af84))

## [0.5.0](https://github.com/enekesabel/playwright-lite/compare/v0.4.0...v0.5.0) (2026-09-24)


### Features

* add Page events emitter and pageerror ([1010656](https://github.com/enekesabel/playwright-lite/commit/10106563a4a72c67cb6476584663ade51083f2b2))
* console event and consoleMessages ([#142](https://github.com/enekesabel/playwright-lite/issues/142)) ([5121823](https://github.com/enekesabel/playwright-lite/commit/5121823937a79efd13cbe056195cfce1dff2f242))
* emit framenavigated for same-document URL changes ([28015b2](https://github.com/enekesabel/playwright-lite/commit/28015b2505ada94c00b51d422189921eeda906b9))
* implement exposeFunction, exposeBinding and evaluate exposeFunctions ([#139](https://github.com/enekesabel/playwright-lite/issues/139)) ([a288729](https://github.com/enekesabel/playwright-lite/commit/a28872939a590f96b0fe3eabf8699e7c21c501b6))
* implement pageErrors and clearPageErrors with listeners from page creation ([d44eae4](https://github.com/enekesabel/playwright-lite/commit/d44eae45c06a4b7681d580871dcb9302865cd603))
* observe fetch as Page network events, waitForRequest and waitForResponse ([2e7c965](https://github.com/enekesabel/playwright-lite/commit/2e7c965d0484cf980515da97aa6bd3f942f052f2))
* observe XMLHttpRequest through the shared network wrapper ([1915a3d](https://github.com/enekesabel/playwright-lite/commit/1915a3d9a6c1e1e257f27a68a2ce38e0fca5fcf7))
* resolve networkidle over observed fetch and XHR ([#145](https://github.com/enekesabel/playwright-lite/issues/145)) ([624b013](https://github.com/enekesabel/playwright-lite/commit/624b0134ea1927a458b284684a7d45209c444f1b))
* wrap window.alert/confirm/prompt as Page dialog events ([#140](https://github.com/enekesabel/playwright-lite/issues/140)) ([295472b](https://github.com/enekesabel/playwright-lite/commit/295472b6d16b14e4d4359030048e9c8dd79b4d66))


### Bug Fixes

* forward dialogs to the Site's wrapper once no dialog listener is left ([#150](https://github.com/enekesabel/playwright-lite/issues/150)) ([39f66b9](https://github.com/enekesabel/playwright-lite/commit/39f66b9a3b8f402a8f75f50eaa706004b063fcc3))
* report each request once when requests() and a network listener are both active ([#147](https://github.com/enekesabel/playwright-lite/issues/147)) ([2d40504](https://github.com/enekesabel/playwright-lite/commit/2d405044058b48381ca37acd9c51ae3f92230132))

## [0.4.0](https://github.com/enekesabel/playwright-lite/compare/v0.3.0...v0.4.0) (2026-09-21)


### Features

* add browser expect foundation ([e61a765](https://github.com/enekesabel/playwright-lite/commit/e61a76510084f79759c8e3745394c8480d2e5642))
* add current-document navigation waits ([b491315](https://github.com/enekesabel/playwright-lite/commit/b4913157f60b2d390ea6dab36f104213bddaf535))
* add locator assertions ([c642d46](https://github.com/enekesabel/playwright-lite/commit/c642d46425d5ac211c1c54c5ed7971d0f1c25566))
* add Page title and URL assertions ([#114](https://github.com/enekesabel/playwright-lite/issues/114)) ([5a5880d](https://github.com/enekesabel/playwright-lite/commit/5a5880d5245865fbb8a4ea969c9928d7ad97c05a))

## [0.3.0](https://github.com/enekesabel/playwright-lite/compare/v0.2.1...v0.3.0) (2026-09-18)


### Features

* accept force, steps and signal on the pinned actions ([#77](https://github.com/enekesabel/playwright-lite/issues/77)) ([3802a3c](https://github.com/enekesabel/playwright-lite/commit/3802a3c1e1253d5c8b7aaa9f589bcec10102e30a)), closes [#59](https://github.com/enekesabel/playwright-lite/issues/59)
* add addScriptTag, addStyleTag and Locator.drop ([#88](https://github.com/enekesabel/playwright-lite/issues/88)) ([838f38a](https://github.com/enekesabel/playwright-lite/commit/838f38af0db6e41744f3f5d3d3fee99c41957a6d))
* add ElementHandle fill, focus, type, selectOption, setInputFiles and dispatchEvent ([#76](https://github.com/enekesabel/playwright-lite/issues/76)) ([34b764c](https://github.com/enekesabel/playwright-lite/commit/34b764c3aecdb47ecb1acd4e717da38e2f2eaadf)), closes [#57](https://github.com/enekesabel/playwright-lite/issues/57)
* add ElementHandle scrollIntoViewIfNeeded, selectText and press ([#71](https://github.com/enekesabel/playwright-lite/issues/71)) ([a833017](https://github.com/enekesabel/playwright-lite/commit/a8330175b406b77a4399f84aeb68631f23cd5202)), closes [#56](https://github.com/enekesabel/playwright-lite/issues/56)
* add Locator.waitForFunction ([f1248bf](https://github.com/enekesabel/playwright-lite/commit/f1248bf82ee8965f520ce0d6a753442fb5327fdc))
* return real JSHandles from evaluateHandle ([#94](https://github.com/enekesabel/playwright-lite/issues/94)) ([76092e0](https://github.com/enekesabel/playwright-lite/commit/76092e051c9b3a55d8ca68c280ef4f26a211eecb))
* type text like Playwright's events and caret ([#72](https://github.com/enekesabel/playwright-lite/issues/72)) ([b262644](https://github.com/enekesabel/playwright-lite/commit/b2626448b4dc815e71a52efed2af650624b5a460)), closes [#55](https://github.com/enekesabel/playwright-lite/issues/55)


### Bug Fixes

* correct ElementHandle error messages and the compatibility note ([#75](https://github.com/enekesabel/playwright-lite/issues/75)) ([b061c89](https://github.com/enekesabel/playwright-lite/commit/b061c8986f18da45a4dc0e5b083614c9f5cb596e)), closes [#58](https://github.com/enekesabel/playwright-lite/issues/58)
* validate and report fill and selectOption like Playwright ([#74](https://github.com/enekesabel/playwright-lite/issues/74)) ([c19d06c](https://github.com/enekesabel/playwright-lite/commit/c19d06cc814a758275cef4d976badca633905104)), closes [#54](https://github.com/enekesabel/playwright-lite/issues/54)

## [0.2.1](https://github.com/enekesabel/playwright-lite/compare/v0.2.0...v0.2.1) (2026-09-17)


### Bug Fixes

* keep upstream:sync from rewriting corpus.ts beyond the spec hashes ([ffbfb46](https://github.com/enekesabel/playwright-lite/commit/ffbfb46c9264ccc9748bb0710a7094f5d94d9cd8))
* report goto and strict-mode errors like Playwright ([#68](https://github.com/enekesabel/playwright-lite/issues/68)) ([f7c5e57](https://github.com/enekesabel/playwright-lite/commit/f7c5e57274533043b8eb19536a270572e9e36804)), closes [#53](https://github.com/enekesabel/playwright-lite/issues/53)

## [0.2.0](https://github.com/enekesabel/playwright-lite/compare/v0.1.0...v0.2.0) (2026-09-17)


### Features

* expand common action parity ([#16](https://github.com/enekesabel/playwright-lite/issues/16)) ([6917319](https://github.com/enekesabel/playwright-lite/commit/6917319cf1ed06e813b701c8c30d838c7e068db6))
* match Playwright selector action strictness semantics ([3abd4a7](https://github.com/enekesabel/playwright-lite/commit/3abd4a7ab72235b978e5cb426a5ea5c0ba9bb457))


### Bug Fixes

* match the pinned options of isVisible and isHidden ([e72a553](https://github.com/enekesabel/playwright-lite/commit/e72a5537233f7ec0dccaf7938172f43e0c066ffb))
* prefix query-abort errors with their API name ([a8f1821](https://github.com/enekesabel/playwright-lite/commit/a8f1821f4a78d6b93f5cd27b3474bb98301f7ca9))

## 0.1.0 (2026-09-14)


### Features

* add standalone browser runtime ([9475a0a](https://github.com/enekesabel/playwright-lite/commit/9475a0a34ad30ba9d74ff75757532a73e5b7162b))
* deepen browser-local pointer action compatibility ([a663447](https://github.com/enekesabel/playwright-lite/commit/a663447c44e884eed77aab065528bb4f4af67d95))
* support localstorage, highlight ([c592b88](https://github.com/enekesabel/playwright-lite/commit/c592b880b7a5f13af82f1796e6d9340061783132))


### Bug Fixes

* accept generated release manifest ([#13](https://github.com/enekesabel/playwright-lite/issues/13)) ([69709a3](https://github.com/enekesabel/playwright-lite/commit/69709a3cdbad338ed445ec1c8830392673ff612a))
* align evaluation semantics with pinned Playwright ([5514f8c](https://github.com/enekesabel/playwright-lite/commit/5514f8c422d657c67d0302691087a1fb1d5aa8f4)), closes [#2](https://github.com/enekesabel/playwright-lite/issues/2)
