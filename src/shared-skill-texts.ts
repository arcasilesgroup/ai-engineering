// Which skill texts ai-eng has installed, so a copy it wrote is told from one a person edited.
// Where the filesystem refuses links, each coding agent's folder holds copies of the skills
// instead of links to the canon, and only their bytes say whose they are.

import { createHash } from "node:crypto";
import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { hashFile } from "./shared-hash.ts";

/** Every text of each skill that releases 3.0.7 (the first to write copies) to 5.1.0 published,
 *  oldest first. Those releases never refreshed a copy nor recorded what they wrote in it, so a
 *  copy may hold any of them. The list is closed: later releases record each text on the machine
 *  (`recordCanonOwnership`). Inside a skill's folder, this prints its digest:
 *  `find . -type f | sed 's|^\./||' | LC_ALL=C sort | xargs shasum -a 256 | shasum -a 256`. */
export const PUBLISHED_SKILL_DIGESTS: Readonly<Record<string, readonly string[]>> = {
  "a11y-audit": ["f017cc06ed8eec31b079e9b5b342bf573374742b65cd781fe8ce4dfb53ba4449"],
  "ai-adversarial-loop": [
    "6adfc8f20eeede376e08d1362004c19acd608760bee8efd8660d3b8841bfaa82",
    "b2080d6b3839c7e55db569f1441c80183da8b421475ceea77ab5610e7fe745cd",
    "1be0b25d672123b3521c9e2a4ea7f2d4e039b71141fdf682cc0c000df5fedd81",
  ],
  "ai-agents-md": ["ec6e860a763a829595ec132a8a08141e58770c4a4e31aa54a12198a27bb8563c"],
  "ai-architect": [
    "4604f1326a13113b43ab82db2b6ad8695207cae1d97643f368b9b289c7a0a0af",
    "8f8653a47dd4cb9f1aafacf9e96ec95e5dd5bb6c2a3f80b019858d0f23765af7",
    "fed466df94d479f1f7161dc23abe8e52f7a0056052ab957f3df28063b0f57432",
    "8192c152b051bf27764dba940c47bf9bbb03062b8fa4ce6aa64ad01dd275f42f",
  ],
  "ai-audit-code": [
    "cdd327e4d2a8138d41da90722a47c51a3b404e1803cb7bb77e052ed65e02c231",
    "37dea38beca2254390cca78d27e654ca506a1db913e394cbcc36614bf10f172a",
  ],
  "ai-audit-design": [
    "295888efc965a39fdd9f30e6e56eb9045183344a87b949f99d8ad6c4e9898f45",
    "2a11f47e6bc319e2d455872fe1a493eb5b6a1c9718d4225b468c073a82dc5a6d",
    "63db1e5fe42d9fb979e3012d5350cf9ee4f7a003774915b9c96ecaf329d3d652",
    "6552cb890c0463c143f7256e1608d03c5a686edb73afd73083dee363e3961c8d",
  ],
  "ai-audit-docs": [
    "9defd7a427528747e64d4838d1df03f138d9c7385535ef6fa1a345b0dfa87d38",
    "84213dee5dc80b91f396836b0be2cf620244412b3141abee5008482fb265abc7",
  ],
  "ai-brainstorm": [
    "9845d6f561e0629cfd881c2537641a234b8134b83911c168e3d1d16a090d7bc5",
    "890abb9c797f8e1e06340612d940d7fa95e079f2b230cd8bfb22b667a349abf8",
    "bd46fac612713be3d8ce954dc1f8fe21028a48e58299ffc92d655bda0679f351",
  ],
  "ai-codegraph": ["cae4314c357bfcc7af72706cb8e5065fc4c40dde7fba56fed9eb1881d3a124b5"],
  "ai-config-to-project": [
    "ad7d1c71e5020eca580bc1e2e6fbce8fbdcdbfa96e69a97badca8d93177c58fd",
    "6ed655f803089360ef218434e3eb95fe3276421375e4743766337b1d580d4cc6",
  ],
  "ai-debug": ["d47bcbb3b3ae98d1c741c82c3ecf95eb5df0ea31df2d7274a781c50fcfb65b25"],
  "ai-design-md-planner": [
    "2006e037e79925a40416899c0bb39e3f089c6afdbf74c032b4a01fe033f037ee",
    "c1a2026c6010cf83496ac5542f519ab499de1c531b4ada1ab3df23607565e5c1",
  ],
  "ai-explore": ["649dcacde0d6e1069588c10e6c05467dbe779a7a2186e342f31ea234a1193392"],
  "ai-geo-seo": ["17d27c612070bde3ef4835dfb292fa82b333fc970b47d38fe3701f801c7b962b"],
  "ai-git-cleanup": ["386b25204175f1e1706efcd9e655d99a523b7e87bd3520842675407b8b6cef3e"],
  "ai-issue-report": [
    "e844c074ef00b40d1b99bf2797413b3db79486b752839f1b6a8c0224d1a8aa52",
    "ed86ab4d2156dd3f8bcea3d593d763fa3a8a13c5853b1015d207a7b6fd2c7a8d",
  ],
  "ai-note": ["4e9b64a8a337d82ab10418cee21f51491485d66bbfba9481fa97a857ad8309d1"],
  "ai-orchestrator": [
    "3f19b46d8e5343bf4f04c49c6f302a294c3f70b47088db1c53efa55f16e90918",
    "df59868544f7ff442c7d9e96129003cb02d130aa6110ad2f69b428f9c7b4b654",
    "5cfaa8176abcb3a015be789d6cd4370a3bef9011d56a3e7547dd387dbb5971bf",
    "326d34037c2420c22b6361b50f8cf039682cc30607ca3d813c539e7ba129113b",
  ],
  "ai-pr": [
    "b42da85390e300045dc81f7641ccc19ce84e0ed1c6e69e08e3c266d86a15bd85",
    "06f5bccecd7b14bcd47da1365c18a3e4559435a19c4c118c6e29bc61eb690e67",
    "efdb53318774a56f4749ff4057b1c8d54acf93104d3fc4b508438daa124346e4",
  ],
  "ai-prototype": [
    "82cd893338fed82bb205cfd74e08b67d1cb691a46277595b0280342b484c36cb",
    "1cc3bbf756af9d90ae9a8514347b3b94ad72fa3f976f1724af0d480723c75684",
  ],
  "ai-read-docs": ["2fc46b50d5590f02149f2e3d882b6217989cb3c288a2f6783701370f63461967"],
  "ai-refresh-project": [
    "d397729208544a1c20486cf93522366858dcbaa640f36e1f5ebb3ab1e2a17ca0",
    "ddbf6e1776f53e4e8ae1713004f9362fdddf8808fa632703c7a6cf27737c1626",
    "049be787495565fbf9bee14f184ff3fca6aff4584cd51b04359c9f1407d23946",
  ],
  "ai-research": [
    "b81246454831c231072d32272e2d7d54e6f759a824e0834bb5f248368d3c84bb",
    "02f8d6170796ad42a9d17641020f2a15a567d61463b70d962cd0c20d36bbc8b0",
  ],
  "ai-review-ui": [
    "8dd4a358b4530d804a6f998c95f9bb1ef4c2842cb6dd65ee461cb85f1f285c8d",
    "4fdc02c9320eadf740ca7a725540fc8d98e94bccfb04b9a4139f0607e710c588",
    "bf949fe6f9b2d864126803cc661264e53399cda895f37e6b7b6b15c193ffe377",
  ],
  "ai-security": [
    "1bb39694b89641251974a104025e713d51d183eb22271dc51949352560b0043b",
    "e578346ec6a9ca5fe424f64e30bbaa99fdd53a478363f22c2f8c8356adc83b8e",
    "9a8430947df395fa87eae515e30b8c319c363421fa3d7c87a7955ac492be9a11",
  ],
  "ai-stress-test": ["c16e18457d703974fa3e95914adc034689c1ed7b9bdba4c10e5f0c5649a8db90"],
  "ai-test-planner": [
    "1bda90fbb6b847e9049b28213be0f45913b55cb3de293c583875d5d115f378dd",
    "5794bd7e63f02dea74279a24873edc88e264e2f00a218c3102f9f5bee427c5c6",
  ],
  "ai-triage": [
    "fa265d23ba091cd44936fad1c09dc101d9faede11e29753347ac41598a597b98",
    "364ef80d61bd863afc5c1b8be215b4c3a7b34da463402a10674bac5b5eb3763e",
  ],
  "ai-verify": [
    "6179538eade6440dbc8deaa6e75c92d4cfe2149b5965da4d73bcf25a9a492b67",
    "e5ec5772153eac975add8fa36d1073f574f02b3e57501506c006e915790336e5",
    "5e8309c173c226b51f8fea01f864ae7bfdd4ee7dfe0fd25e77d7ce2729f4ffd2",
  ],
  "ai-visual-recap": [
    "7c881ae7f294f2034d44cd5a48cce72d0c4ba05f488681c73a9837d9a06046cd",
    "205cd7c5daef158bd205e62ad60a84d8d9326f8de218aa105ba1771a3be28081",
  ],
  "ai-write": [
    "30cf07eaf0f63969634156e418e69992934bc95ca86f7fc9a4deb561452b9345",
    "4e4b01ca87fca51d51275b2941357298a7822288976874e81ec6fcf230f51592",
  ],
  "ai-writing-behavior": ["ffb4b23740e3528212ced07590abba938745c68249bf5a0162f1f44410ae892c"],
  "build-check": ["14a1c6bef72bfea29e2cb4e0c98abbf1c54174a1f8cd167f1a14550be4e6d4be"],
  "code-audit": ["a536f96b7b989ce5177076813cf050bd23756ad293ed47106a7f8cc7e04e3412"],
  "design-check": ["da8cb2a00117ff55f4a3d5ae7d190f563c3c07d041ff464cb8b3c45c7add6579"],
  "feature-verify": ["2cb57042272f973dd4a20d62d3b4256538add4aa091236e84cf81aaa633fc373"],
  "full-review": ["4cd6c7116af5a7c1a36e3d02c0cdea3ab8606a5346d4aab945f05e089508beea"],
  "perf-audit": ["a6a283f86676d4b5c70be364d6f62434065bb6a0851ea7c68e94fcbe1bc4a3e9"],
  "review-router": ["0b3b56b122d5a5d072d5bb0c635d1087cadc47a10002f399bd47a05ea79c650f"],
  "second-opinion": ["ea8ecb80918049a755d302c8eb752d91e2bdf53dca9d38d7783db79db3cdac80"],
  "security-audit": [
    "54b457d37cdc2248f81e027f08333d76e8a43684a6ec3f6679eac3060d53b688",
    "4df29a8b2578702936d63fa2ef04eeb40a835618504514ca41048c5319ca2456",
  ],
  "spec-extract": ["4b8ed98d6432a1aedf08205458b9410b9495c6d292fe0f4f765a123e782cbb25"],
  "verify-feature": ["1ec9493ca259ad19b0edf951de7f2d8244a724d063efe09e7b86c21e52e3bca0"],
};

/** One digest for a whole skill, from the sha256 of each of its files by path inside the folder. */
export function digestOfFiles(files: ReadonlyMap<string, string>): string {
  const lines = [...files].sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, hash]) => `${hash}  ${path}\n`);
  return createHash("sha256").update(lines.join("")).digest("hex");
}

/** The digest of a skill folder on disk. Null when it cannot be read, or holds what no copy of
 *  ai-eng's does (a link, a socket, an empty folder): the doubt always keeps the folder. */
export function skillFolderDigest(directory: string): string | null {
  const files = new Map<string, string>();
  const holdsOnlyFiles = (folder: string, prefix: string): boolean => {
    const entries = readdirSync(folder, { withFileTypes: true });
    return entries.length > 0 && entries.every((entry) => {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) return holdsOnlyFiles(path, `${prefix}${entry.name}/`);
      if (entry.isFile()) files.set(`${prefix}${entry.name}`, hashFile(path));
      return entry.isFile();
    });
  };
  try {
    return lstatSync(directory).isDirectory() && holdsOnlyFiles(directory, "") ? digestOfFiles(files) : null;
  } catch {
    return null;
  }
}
