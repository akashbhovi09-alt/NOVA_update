#!/bin/bash

# Resolve installer.sh location
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

# Go one level up → com.PSG.Nova
SOURCE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

# CEP extensions root
CEP_ROOT="/Library/Application Support/Adobe/CEP/extensions"

# Extension folder name
EXTENSION_NAME="com.PSG.Nova"
DEST_DIR="$CEP_ROOT/$EXTENSION_NAME"

# Safety check
if [ ! -d "$SOURCE_DIR" ]; then
  echo "Source directory does not exist!"
  exit 1
fi

# Create CEP root if missing
if [ ! -d "$CEP_ROOT" ]; then
  sudo mkdir -p "$CEP_ROOT"
fi

# Remove old version (clean overwrite)
if [ -d "$DEST_DIR" ]; then
  echo "Removing existing $EXTENSION_NAME"
  sudo rm -rf "$DEST_DIR"
fi

# Copy full extension folder
echo "Installing $EXTENSION_NAME ..."
sudo cp -R "$SOURCE_DIR" "$CEP_ROOT"

# Enable CEP Debug Mode
echo "Setting PlayerDebugMode..."
sudo bash -c "
defaults write com.adobe.CSXS.7 PlayerDebugMode 1
defaults write com.adobe.CSXS.8 PlayerDebugMode 1
defaults write com.adobe.CSXS.9 PlayerDebugMode 1
defaults write com.adobe.CSXS.10 PlayerDebugMode 1
defaults write com.adobe.CSXS.11 PlayerDebugMode 1
defaults write com.adobe.CSXS.12 PlayerDebugMode 1
"

# Success message
echo "INSTALL SUCCESSFUL"
osascript -e 'display dialog "INSTALL SUCCESSFUL" buttons {"OK"} default button "OK"'

exit 0
