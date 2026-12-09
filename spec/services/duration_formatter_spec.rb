require "rails_helper"

RSpec.describe DurationFormatter do
  describe ".words" do
    it "says minutes, rounded, as an album's footer does" do
      expect(described_class.words(47 * 60 + 40)).to eq("48 minutes")
    end

    it "says one minute in the singular" do
      expect(described_class.words(65)).to eq("1 minute")
    end

    it "adds the hours over an hour" do
      expect(described_class.words(62 * 60)).to eq("1 hour, 2 minutes")
    end

    it "leaves out minutes on the hour" do
      expect(described_class.words(2 * 3600 + 10)).to eq("2 hours")
    end

    it "says 0 minutes for nothing" do
      expect(described_class.words(nil)).to eq("0 minutes")
    end
  end
end
