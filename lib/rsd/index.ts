// RSD services: connect to the device control plane (check-in), transfer files (AFC), and
// install apps (installation_proxy). Internal framing (length-prefixed plist) is hidden.

// Stream layer
export { rsdCheckin, SERVICES, type ByteStream } from "./stream"

// Reaching the device: the tunnel and the service table on it
export { openDeviceLink, REMOTED_PORT, type DeviceLink, type RsdTunnel } from "./device"
export { RsdClient, requireService, type RsdHandshake, type RsdService } from "./rsd"

// AFC — file transfer
export { AfcClient, uploadTree, parseFileInfo } from "./afc"

// Deploy & install
export { deployBundle, describeBundle } from "./deploy"
export { InstallationProxy, installCommand, readInstallStatus, stagingPath } from "./installation"
