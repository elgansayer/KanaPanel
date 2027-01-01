"""Add simulator UI tests to the synced app in the disposable CI checkout."""
import json
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
import uuid

app_dir = Path(sys.argv[1])
project = app_dir / "App.xcodeproj"
shutil.copyfile(Path(__file__).with_name("LibrarySmoke.swift"), app_dir / "LibrarySmoke.swift")

# Expose the seeded fixture to Files only in the disposable simulator build.
info = app_dir / "App" / "Info.plist"
settings = plistlib.loads(info.read_bytes())
settings["UIFileSharingEnabled"] = True
settings["LSSupportsOpeningDocumentsInPlace"] = True
info.write_bytes(plistlib.dumps(settings))

pbx = project / "project.pbxproj"
data = json.loads(subprocess.check_output(["plutil", "-convert", "json", "-o", "-", pbx]))
objects = data["objects"]
root = objects[data["rootObject"]]
app, = [key for key in root["targets"] if objects[key]["name"] == "App"]


def add(isa, **fields):
    key = uuid.uuid4().hex[:24].upper()
    objects[key] = dict(isa=isa, **fields)
    return key


source = add("PBXFileReference", path="LibrarySmoke.swift", lastKnownFileType="sourcecode.swift",
             sourceTree="<group>")
objects[root["mainGroup"]]["children"].append(source)
product = add("PBXFileReference", path="Smoke.xctest", explicitFileType="wrapper.cfbundle",
              sourceTree="BUILT_PRODUCTS_DIR")
objects[root["productRefGroup"]]["children"].append(product)
sources = add("PBXSourcesBuildPhase", buildActionMask="2147483647",
              files=[add("PBXBuildFile", fileRef=source)], runOnlyForDeploymentPostprocessing="0")
config = add("XCBuildConfiguration", name="Debug", buildSettings=dict(
    PRODUCT_BUNDLE_IDENTIFIER="app.kanapanel.reader.Smoke", PRODUCT_NAME="Smoke",
    GENERATE_INFOPLIST_FILE="YES", SWIFT_VERSION="5.0", TEST_TARGET_NAME="App",
    SDKROOT="iphoneos", TARGETED_DEVICE_FAMILY="1"))
proxy = add("PBXContainerItemProxy", containerPortal=data["rootObject"], proxyType="1",
            remoteGlobalIDString=app, remoteInfo="App")
test = add("PBXNativeTarget", name="Smoke", productName="Smoke", productReference=product,
           productType="com.apple.product-type.bundle.ui-testing", buildPhases=[sources],
           dependencies=[add("PBXTargetDependency", target=app, targetProxy=proxy)],
           buildConfigurationList=add("XCConfigurationList", buildConfigurations=[config],
                                      defaultConfigurationName="Debug"))
root["targets"].append(test)
root["attributes"]["TargetAttributes"][test] = {"TestTargetID": app}
pbx.write_bytes(plistlib.dumps(data))

schemes = project / "xcshareddata/xcschemes"
schemes.mkdir(parents=True, exist_ok=True)
reference = f'''<BuildableReference BuildableIdentifier="primary" BlueprintIdentifier="{test}"
    BuildableName="Smoke.xctest" BlueprintName="Smoke" ReferencedContainer="container:App.xcodeproj"/>'''
(schemes / "Smoke.xcscheme").write_text(f'''<Scheme version="1.7">
  <BuildAction buildImplicitDependencies="YES">
    <BuildActionEntries>
      <BuildActionEntry buildForTesting="YES">{reference}</BuildActionEntry>
    </BuildActionEntries>
  </BuildAction>
  <TestAction buildConfiguration="Debug">
    <Testables><TestableReference skipped="NO">{reference}</TestableReference></Testables>
  </TestAction>
</Scheme>
''')
