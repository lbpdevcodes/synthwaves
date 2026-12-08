require "rails_helper"

# The contrast specs trust this arithmetic, so it is pinned to known WCAG
# ratios and to Tailwind's own oklch() reds.
RSpec.describe DesignSystem::Color do
  def contrast(a, b) = described_class.parse(a).contrast(described_class.parse(b))

  it "measures black on white at 21:1" do
    expect(contrast("#000000", "#ffffff")).to be_within(0.001).of(21)
  end

  it "measures #777 on white at 4.48:1, just under the 4.5:1 copy needs" do
    expect(contrast("#777", "#fff")).to be_within(0.01).of(4.48)
  end

  it "gives the same ratio whichever color comes first" do
    expect(contrast("#0f2341", "#f195ac")).to eq(contrast("#f195ac", "#0f2341"))
  end

  it "reads oklch() white and black as white and black" do
    expect(contrast("oklch(100% 0 0)", "oklch(0% 0 0)")).to be_within(0.01).of(21)
  end

  it "reads Tailwind's oklch() red-700 as the sRGB red it renders, #c10007" do
    expect(contrast("oklch(50.5% 0.213 27.518)", "#fff")).to be_within(0.05).of(contrast("#c10007", "#fff"))
  end

  it "refuses a value it can't measure, and says how to write one it can" do
    expect { described_class.parse("color-mix(in srgb, red 30%, transparent)") }
      .to raise_error(ArgumentError, /color-mix.*hex or oklch/)
  end
end
