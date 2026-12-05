<script setup lang="ts">
import { withBase } from 'vitepress';
import DefaultTheme from 'vitepress/theme';

const { Layout } = DefaultTheme;
</script>

<template>
  <Layout>
    <!-- The logo is a wide banner, so it sits above the title at full width
         instead of in the square image slot beside it. -->
    <template #home-hero-before>
      <div class="hero-banner">
        <img
          class="light-only"
          :src="withBase('/logo-light.png')"
          alt="Active Directory"
        />
        <img
          class="dark-only"
          :src="withBase('/logo.png')"
          alt="Active Directory"
        />
      </div>
    </template>

    <!-- Release-candidate notice. Remove both templates at 1.0.0, along with
         the @next install commands in the docs, README and MIGRATING.md. -->
    <template #home-hero-actions-after>
      <p class="rc-note">
        1.0 is in release candidate. Install with
        <code>npm install @mrphilipp7/active-directory@next</code>.
      </p>
    </template>
    <template #doc-before>
      <div class="custom-block warning rc-notice">
        <p class="custom-block-title">Release candidate</p>
        <p>
          These docs describe 1.0, which is in release candidate
          (<code>1.0.0-rc</code>). Install it with
          <code>npm install @mrphilipp7/active-directory@next</code>: a plain
          install still gets <code>0.0.2-beta</code>, an older version with a
          different API.
        </p>
      </div>
    </template>
  </Layout>
</template>
