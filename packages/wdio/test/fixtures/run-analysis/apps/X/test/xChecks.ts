import { assertToBe } from "@igs/mobile-wdio";

export async function assertHomeHeading(out: { heading: string }, expected: string) {
  await assertToBe(out.heading, expected, "Heading via helper");
}
