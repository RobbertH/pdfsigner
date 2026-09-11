Pod::Spec.new do |s|
  s.name           = 'PdfRenderer'
  s.version        = '1.0.0'
  s.summary        = 'Renders PDF pages to bitmaps for the PDF Signer app'
  s.description    = 'Local Expo module wrapping CoreGraphics PDF rendering.'
  s.author         = ''
  s.homepage       = 'https://github.com/RobbertH/pdfsigner'
  s.license        = { :type => 'MIT' }
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
