<script lang="ts">
  import type { Snippet } from "svelte";
  import { ArrowLeft } from "lucide-svelte";
  import Button from "$lib/components/ui/Button.svelte";

  let { href, children }: { href: string; children: Snippet } = $props();
</script>

<div>
  <Button variant="ghost" {href}>
    {#snippet leftIcon()}<ArrowLeft />{/snippet}
    {@render children()}
  </Button>
</div>
