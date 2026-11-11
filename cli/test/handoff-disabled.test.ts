import { afterEach, describe, expect, test } from "bun:test"
import { challengeWarning } from "../src/execute/challenge-detection.ts"
import { handoffGuidance } from "../src/mcp.ts"
import { disableHandoffEnvironmentVariable, handoffDisabledMessage, handoffsDisabled } from "../src/session-manager/handoff.ts"

const original = process.env[disableHandoffEnvironmentVariable]

afterEach(() => {
  if (original === undefined) delete process.env[disableHandoffEnvironmentVariable]
  else process.env[disableHandoffEnvironmentVariable] = original
})

describe(disableHandoffEnvironmentVariable, () => {
  test("is on by default and off only when set to 0", () => {
    delete process.env[disableHandoffEnvironmentVariable]
    expect(handoffsDisabled()).toBe(true)
    process.env[disableHandoffEnvironmentVariable] = "1"
    expect(handoffsDisabled()).toBe(true)
    process.env[disableHandoffEnvironmentVariable] = "0"
    expect(handoffsDisabled()).toBe(false)
  })

  test("names the variable and the blocked step", () => {
    const message = handoffDisabledMessage("Complete 2FA")
    expect(message).toContain(disableHandoffEnvironmentVariable)
    expect(message).toContain("Complete 2FA")
  })

  test("MCP instructions tell agents not to hand off", () => {
    process.env[disableHandoffEnvironmentVariable] = "0"
    expect(handoffGuidance()).toContain('call `handoff("what the user should do")`')
    process.env[disableHandoffEnvironmentVariable] = "1"
    expect(handoffGuidance()).toContain("handoffs are disabled")
    expect(handoffGuidance()).toContain("return at once without the user doing anything")
    expect(handoffGuidance()).toContain("You can attempt to solve a captcha or challenge yourself")
    expect(handoffGuidance()).toContain("Never retry-loop a blocked site")
    expect(handoffGuidance()).not.toContain('call `handoff("what the user should do")`')
  })

  test("an unattended interactive challenge allows an attempt and forbids retry loops", () => {
    const warning = challengeWarning({
      vendor: "perimeterx",
      kind: "interactive",
      signal: "text: Press & Hold",
      status: "blocked",
      url: "https://example.com/x",
      waitedMs: 0,
      recommendation: "continue",
    })
    expect(warning).toContain("Handoffs are disabled")
    expect(warning).toContain("You can attempt to solve the captcha or challenge yourself")
    expect(warning).toContain("Never retry-loop a blocked site")
    expect(warning).not.toContain("handoff(")
  })

  test("an unattended outright block reports continue and forbids retry loops", () => {
    process.env[disableHandoffEnvironmentVariable] = "1"
    const warning = challengeWarning({
      vendor: "cloudflare",
      kind: "block",
      signal: "title: Sorry, you have been blocked",
      status: "blocked",
      url: "https://example.com/x",
      waitedMs: 0,
      recommendation: "continue",
    })
    expect(warning).toContain("Never retry-loop a blocked site")
    expect(warning).not.toContain("tell the user")
  })
})

describe("sandbox handoff with handoffs disabled", () => {
  test("handoff and demonstrate return at once with a warning instead of waiting or failing", async () => {
    const { buildSandboxGlobals } = await import("../src/execute/sandbox-globals.ts")
    process.env[disableHandoffEnvironmentVariable] = "1"
    const warnings: string[] = []
    let requested = 0
    let startRan = false
    const context = {}
    const page = { url: () => "https://example.com/login", isClosed: () => false, context: () => context, on: () => {}, off: () => {} }
    const globals = buildSandboxGlobals({
      browser: {} as never,
      context: context as never,
      page: page as never,
      state: {},
      realm: undefined,
      snapshotRefs: {} as never,
      networkCapture: {} as never,
      secrets: {} as never,
      requestHandoff: async () => {
        requested++
        return "resolved"
      },
      isRecordingTarget: undefined,
      isDefaultPage: () => true,
      resolveDefaultPage: async () => page as never,
      disconnectSettled: () => { throw new Error("unused") },
      warnSyntheticInput: () => {},
      warnHandoffSkipped: (warning) => warnings.push(warning),
    })
    await expect(globals.handoff("Complete 2FA", { start: () => { startRan = true } })).resolves.toBeUndefined()
    expect(await globals.demonstrate()).toEqual({ startedUrl: "https://example.com/login", endedUrl: "https://example.com/login", steps: [], code: "" })
    expect(requested).toBe(0)
    expect(startRan).toBe(false)
    expect(warnings).toHaveLength(2)
    expect(warnings[0]).toContain("Complete 2FA")
    expect(warnings[1]).toContain("Demonstrate the browser flow")
  })
})
