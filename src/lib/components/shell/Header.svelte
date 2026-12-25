<script lang="ts">
  import Brand from "./Brand.svelte";
  import LoginButton from "$lib/components/mado/LoginButton.svelte";
</script>

<header data-suisou-layout="row between" data-suisou="container-m px-3 py-3">
  <a href="/">
    <Brand size="lg" />
  </a>
  <div data-suisou-layout="stack s:row">
    <LoginButton label="ログイン" />
    <LoginButton provider="other" label="ほかのサーバーでログイン" />
  </div>
</header>
