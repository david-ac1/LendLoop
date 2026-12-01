"use client";

import { SignInButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { Button, EmptyState, Loading, Section } from "./ui";

/**
 * Signed-out view. Deliberately minimal: brand, tagline, a single sign-in
 * affordance, and a read-only list of available tools showing only the public
 * projection (`name` + `category`).
 */
export default function PublicView() {
  const tools = useQuery(api.tools.listPublicTools);

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-12 px-6 py-16">
      <header className="flex flex-col gap-5">
        <h1 className="text-4xl font-semibold tracking-tight text-text sm:text-5xl">LendLoop</h1>
        <p className="text-lg text-muted sm:text-xl">
          Borrow what you need. Lend what you don’t.
        </p>
        <div>
          <SignInButton mode="modal">
            <Button className="h-10 px-5">Sign in to lend or borrow</Button>
          </SignInButton>
        </div>
      </header>

      <Section title="Available tools" description="A read-only preview. Sign in to request a borrow.">
        {tools === undefined ? (
          <Loading />
        ) : tools.length === 0 ? (
          <EmptyState>No tools are listed as available right now.</EmptyState>
        ) : (
          <ul className="divide-y divide-border border-y border-border">
            {tools.map((tool) => (
              <li key={tool._id} className="flex items-center justify-between gap-4 py-3">
                <span className="font-medium text-text">{tool.name}</span>
                <span className="text-sm capitalize text-muted">{tool.category}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </main>
  );
}
