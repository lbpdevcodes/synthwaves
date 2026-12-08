require "rails_helper"

RSpec.describe DesignSystem::SchemeTokens do
  subject(:scheme) { described_class.new(<<~CSS) }
    :root {
      --palette-navy: #0f2341; /* a note: --not-a-token: #fff; */
    }
    @theme static {
      --color-*: initial;
      --color-ink: var(--palette-navy);
      --backdrop-hero: linear-gradient(180deg, #00a8ff 0%, var(--palette-navy) 100%);
    }
  CSS

  it "resolves a role through the palette it points at" do
    expect(scheme.value("--color-ink")).to eq("#0f2341")
  end

  it "reads a role as a color" do
    expect(scheme.color("--color-ink").contrast(DesignSystem::Color.parse("#0f2341"))).to eq(1)
  end

  it "reads every color stop in a gradient" do
    expect(scheme.colors_in("--backdrop-hero").size).to eq(2)
  end

  it "lists the color roles, so utilities can be checked against them" do
    expect(scheme.color_roles).to eq(%w[ink])
  end

  it "ignores declarations inside comments" do
    expect(scheme.declares?("--not-a-token")).to be(false)
  end

  it "names the token it can't find" do
    expect { scheme.value("--color-nope") }.to raise_error(KeyError, /declares no --color-nope/)
  end
end
