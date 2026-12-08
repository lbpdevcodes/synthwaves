# A color held as linear-light sRGB, read from a hex or oklch() literal, so
# the design-system specs can measure WCAG contrast between two of them.
module DesignSystem
  class Color
    HEX = /\A#(\h{3}|\h{6})\z/
    OKLCH = /\Aoklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)\s*\)\z/

    def self.parse(literal)
      text = literal.strip.downcase
      return from_hex(text[1..]) if text.match?(HEX)
      return from_oklch(*text.match(OKLCH).captures.map(&:to_f)) if text.match?(OKLCH)
      raise ArgumentError, "can't measure #{literal.inspect}: write it as a hex or oklch() color"
    end

    def self.from_hex(digits)
      digits = digits.chars.map { it * 2 }.join if digits.size == 3
      new(*digits.scan(/../).map { |pair| decode(pair.hex / 255.0) })
    end

    def self.decode(channel)
      (channel <= 0.04045) ? channel / 12.92 : ((channel + 0.055) / 1.055)**2.4
    end

    # https://bottosson.github.io/posts/oklab/, clipped to the sRGB gamut
    def self.from_oklch(lightness_percent, chroma, hue_degrees)
      hue = hue_degrees * Math::PI / 180
      new(*Oklab.to_linear_srgb(lightness_percent / 100, chroma * Math.cos(hue), chroma * Math.sin(hue)))
    end

    def initialize(red, green, blue)
      @red, @green, @blue = [red, green, blue].map { it.clamp(0.0, 1.0) }
    end

    def luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue

    def contrast(other)
      darker, lighter = [luminance, other.luminance].minmax
      (lighter + 0.05) / (darker + 0.05)
    end

    private

    attr_reader :red, :green, :blue
  end

  module Oklab
    LMS = [[0.3963377774, 0.2158037573], [-0.1055613458, -0.0638541728], [-0.0894841775, -1.2914855480]].freeze
    RGB = [[4.0767416621, -3.3077115913, 0.2309699292], [-1.2684380046, 2.6097574011, -0.3413193965], [-0.0041960863, -0.7034186147, 1.7076147010]].freeze

    def self.to_linear_srgb(lightness, a, b)
      lms = LMS.map { |(from_a, from_b)| (lightness + from_a * a + from_b * b)**3 }
      RGB.map { |row| row.zip(lms).sum { |weight, cone| weight * cone } }
    end
  end
end
