<script lang="ts">
  import type { Snippet } from "svelte";
  import { AlertCircle } from "lucide-svelte";

  let { children }: { children: Snippet } = $props();
</script>

<p data-suisou-item="notice" data-suisou-layout="row" data-suisou="error" role="alert">
  <AlertCircle data-suisou-text="fs-16" />
  {@render children()}
</p>
