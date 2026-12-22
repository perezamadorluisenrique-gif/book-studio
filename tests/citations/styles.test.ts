import { describe } from "vitest";
import { apaEn } from "./cases/apa-en";
import { apaEs } from "./cases/apa-es";
import { isoEn } from "./cases/iso-en";
import { isoEs } from "./cases/iso-es";
import { vanEn } from "./cases/van-en";
import { vanEs } from "./cases/van-es";
import { runCases } from "./check";

describe("APA 7, English", () => runCases(apaEn, "apa", "en"));
describe("APA 7, Spanish", () => runCases(apaEs, "apa", "es"));
describe("ISO 690, English", () => runCases(isoEn, "iso690", "en"));
describe("ISO 690, Spanish", () => runCases(isoEs, "iso690", "es"));
describe("Vancouver, English", () => runCases(vanEn, "vancouver", "en"));
describe("Vancouver, Spanish", () => runCases(vanEs, "vancouver", "es"));
