const fs = require("fs");
const path = require("path");
const { withDangerousMod } = require("expo/config-plugins");

const MIN_TARGET = "15.1";
const MARKER = "# withPodsDeploymentTarget";

/**
 * Xcode 27 rejects pod targets below iOS 15, and several Google Sign-In pods still declare 9.0–13.4.
 * Raises every pod target to the app's minimum after `react_native_post_install`.
 */
module.exports = function withPodsDeploymentTarget(config) {
  return withDangerousMod(config, [
    "ios",
    (cfg) => {
      const podfilePath = path.join(cfg.modRequest.platformProjectRoot, "Podfile");
      let podfile = fs.readFileSync(podfilePath, "utf8");
      if (!podfile.includes(MARKER)) {
        podfile = podfile.replace(
          /(post_install do \|installer\|\n)/,
          `$1    ${MARKER}\n` +
            `    installer.pods_project.targets.each do |target|\n` +
            `      target.build_configurations.each do |bc|\n` +
            `        if bc.build_settings['IPHONEOS_DEPLOYMENT_TARGET'].to_f < ${MIN_TARGET}\n` +
            `          bc.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '${MIN_TARGET}'\n` +
            `        end\n` +
            `      end\n` +
            `    end\n`
        );
        fs.writeFileSync(podfilePath, podfile);
      }
      return cfg;
    },
  ]);
};
