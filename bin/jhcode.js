#!/usr/bin/env node
'use strict';
require('../src/cli').main(process.argv.slice(2)).catch((err) => {
  console.error('Fatal:', err.message);
  process.exit(1);
});
