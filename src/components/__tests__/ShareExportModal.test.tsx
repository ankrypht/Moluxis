import { render, fireEvent, act } from "@testing-library/react-native";
import { ShareExportModal } from "../ShareExportModal";
import { getShareExportModalStyles } from "../ShareExportModal.styles";
import { getScaleMetrics } from "../../utils/scaling";
import { MoleculeInfo } from "../../types";
import * as shareService from "../../services/share/shareService";
import { Alert } from "../CustomAlert";

// Mock @expo/vector-icons
jest.mock("@expo/vector-icons", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require("react");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require("react-native");
  return {
    Ionicons: (props: any) => React.createElement(View, props),
  };
});

const mockTriggerImpactLight = jest.fn();
const mockTriggerSuccessHaptic = jest.fn();
const mockTriggerSelectionHaptic = jest.fn();

jest.mock("../../utils/haptics", () => ({
  triggerImpactLight: () => mockTriggerImpactLight(),
  triggerSuccessHaptic: () => mockTriggerSuccessHaptic(),
  triggerSelectionHaptic: () => mockTriggerSelectionHaptic(),
}));

jest.mock("../../services/share/shareService", () => ({
  getCompoundPubChemUrl: jest.fn((cid) =>
    cid ? `https://pubchem.ncbi.nlm.nih.gov/compound/${cid}` : null,
  ),
  shareCompoundDetails: jest.fn().mockResolvedValue(true),
  sharePubChemLink: jest.fn().mockResolvedValue(true),
  shareNameAndFormula: jest.fn().mockResolvedValue(true),
  shareSnapshotImage: jest.fn().mockResolvedValue(true),
}));

const sampleMolecule: MoleculeInfo = {
  name: "Caffeine",
  formula: "C8H10N4O2",
  molecularWeight: "194.19 g/mol",
  cid: "2519",
  sdf2d: "sdf2d-data",
  sdf3d: "sdf3d-data",
  cif: "",
  codId: null,
  useCif: false,
  synonyms: ["caffeine"],
  description: "Caffeine description",
  properties: {},
  safety: {},
};

describe("ShareExportModal", () => {
  const metrics = getScaleMetrics(390, 844, {
    top: 44,
    right: 0,
    bottom: 34,
    left: 0,
  });
  const styles = getShareExportModalStyles(metrics);

  const defaultProps = {
    visible: true,
    onClose: jest.fn(),
    moleculeData: sampleMolecule,
    snapshotUri: "data:image/png;base64,sample-img",
    isCapturingSnapshot: false,
    onRefreshSnapshot: jest.fn(),
    styles,
    isLandscape: false,
    height: 844,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("does not render when visible is false or moleculeData is null", () => {
    const { queryByTestId, rerender } = render(
      <ShareExportModal {...defaultProps} visible={false} />,
    );
    expect(queryByTestId("share-preview-card")).toBeNull();

    rerender(<ShareExportModal {...defaultProps} moleculeData={null} />);
    expect(queryByTestId("share-preview-card")).toBeNull();
  });

  it("renders preview card with molecule details and snapshot image", () => {
    const { getByText, getByTestId } = render(
      <ShareExportModal {...defaultProps} />,
    );

    expect(getByText("CAFFEINE")).toBeTruthy();
    expect(getByText("CID: 2519")).toBeTruthy();
    expect(getByText("194.19 g/mol")).toBeTruthy();
    expect(getByTestId("snapshot-preview-image")).toBeTruthy();
  });

  it("triggers onClose and haptics when close button or backdrop is pressed", () => {
    const onClose = jest.fn();
    const { getByTestId } = render(
      <ShareExportModal {...defaultProps} onClose={onClose} />,
    );

    const closeBtn = getByTestId("close-share-modal");
    fireEvent.press(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockTriggerImpactLight).toHaveBeenCalledTimes(1);

    const backdrop = getByTestId("share-modal-backdrop");
    fireEvent.press(backdrop);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("auto-triggers onRefreshSnapshot when visible and no snapshot exists", () => {
    const onRefreshSnapshot = jest.fn();
    render(
      <ShareExportModal
        {...defaultProps}
        snapshotUri={null}
        onRefreshSnapshot={onRefreshSnapshot}
      />,
    );

    expect(onRefreshSnapshot).toHaveBeenCalledTimes(1);
  });

  it("does not re-trigger onRefreshSnapshot continuously if snapshot remains null and isCapturingSnapshot is false", () => {
    const onRefreshSnapshot = jest.fn();
    const { rerender } = render(
      <ShareExportModal
        {...defaultProps}
        snapshotUri={null}
        isCapturingSnapshot={false}
        onRefreshSnapshot={onRefreshSnapshot}
      />,
    );

    expect(onRefreshSnapshot).toHaveBeenCalledTimes(1);

    // Simulate re-renders where capture failed and snapshotUri is still null
    rerender(
      <ShareExportModal
        {...defaultProps}
        snapshotUri={null}
        isCapturingSnapshot={false}
        onRefreshSnapshot={onRefreshSnapshot}
      />,
    );
    rerender(
      <ShareExportModal
        {...defaultProps}
        snapshotUri={null}
        isCapturingSnapshot={false}
        onRefreshSnapshot={onRefreshSnapshot}
      />,
    );

    // Should remain 1 (no infinite loop)
    expect(onRefreshSnapshot).toHaveBeenCalledTimes(1);
  });

  it("resets capture attempt when modal is closed and re-opened", () => {
    const onRefreshSnapshot = jest.fn();
    const { rerender } = render(
      <ShareExportModal
        {...defaultProps}
        visible={true}
        snapshotUri={null}
        isCapturingSnapshot={false}
        onRefreshSnapshot={onRefreshSnapshot}
      />,
    );

    expect(onRefreshSnapshot).toHaveBeenCalledTimes(1);

    // Close modal
    rerender(
      <ShareExportModal
        {...defaultProps}
        visible={false}
        snapshotUri={null}
        isCapturingSnapshot={false}
        onRefreshSnapshot={onRefreshSnapshot}
      />,
    );

    // Re-open modal
    rerender(
      <ShareExportModal
        {...defaultProps}
        visible={true}
        snapshotUri={null}
        isCapturingSnapshot={false}
        onRefreshSnapshot={onRefreshSnapshot}
      />,
    );

    expect(onRefreshSnapshot).toHaveBeenCalledTimes(2);
  });

  it("resets capture attempt when moleculeData changes while visible", () => {
    const onRefreshSnapshot = jest.fn();
    const { rerender } = render(
      <ShareExportModal
        {...defaultProps}
        visible={true}
        moleculeData={sampleMolecule}
        snapshotUri={null}
        isCapturingSnapshot={false}
        onRefreshSnapshot={onRefreshSnapshot}
      />,
    );

    expect(onRefreshSnapshot).toHaveBeenCalledTimes(1);

    const differentMolecule = {
      ...sampleMolecule,
      cid: "9999",
      name: "Aspirin",
    };

    // Change moleculeData
    rerender(
      <ShareExportModal
        {...defaultProps}
        visible={true}
        moleculeData={differentMolecule}
        snapshotUri={null}
        isCapturingSnapshot={false}
        onRefreshSnapshot={onRefreshSnapshot}
      />,
    );

    expect(onRefreshSnapshot).toHaveBeenCalledTimes(2);
  });

  it("resets capture attempt when switching between non-CID structures", () => {
    const onRefreshSnapshot = jest.fn();
    const nonCidMoleculeA: MoleculeInfo = {
      ...sampleMolecule,
      cid: "",
      name: "NonCidA",
      codId: "10001",
    };
    const nonCidMoleculeB: MoleculeInfo = {
      ...sampleMolecule,
      cid: "",
      name: "NonCidB",
      codId: "10002",
    };

    const { rerender } = render(
      <ShareExportModal
        {...defaultProps}
        visible={true}
        moleculeData={nonCidMoleculeA}
        snapshotUri={null}
        isCapturingSnapshot={false}
        onRefreshSnapshot={onRefreshSnapshot}
      />,
    );

    expect(onRefreshSnapshot).toHaveBeenCalledTimes(1);

    // Switch to another non-CID structure
    rerender(
      <ShareExportModal
        {...defaultProps}
        visible={true}
        moleculeData={nonCidMoleculeB}
        snapshotUri={null}
        isCapturingSnapshot={false}
        onRefreshSnapshot={onRefreshSnapshot}
      />,
    );

    expect(onRefreshSnapshot).toHaveBeenCalledTimes(2);
  });

  it("shares 3D snapshot image when share button is tapped", async () => {
    const { getByTestId } = render(<ShareExportModal {...defaultProps} />);

    const shareSnapshotBtn = getByTestId("action-share-snapshot");
    await act(async () => {
      fireEvent.press(shareSnapshotBtn);
    });

    expect(shareService.shareSnapshotImage).toHaveBeenCalledWith(
      "data:image/png;base64,sample-img",
      "Caffeine",
    );
    expect(mockTriggerSuccessHaptic).toHaveBeenCalled();
  });

  it("shows Snapshot Unavailable alert without queuing or auto-sharing when snapshot is missing and no full capture handler is provided", async () => {
    const alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const onRefreshSnapshot = jest.fn();
    const { getByTestId, rerender } = render(
      <ShareExportModal
        {...defaultProps}
        snapshotUri={null}
        onRefreshSnapshot={onRefreshSnapshot}
      />,
    );

    onRefreshSnapshot.mockClear();

    const shareSnapshotBtn = getByTestId("action-share-snapshot");
    await act(async () => {
      fireEvent.press(shareSnapshotBtn);
    });

    expect(onRefreshSnapshot).not.toHaveBeenCalled();
    expect(shareService.shareSnapshotImage).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith(
      "Snapshot Unavailable",
      expect.stringContaining("Could not capture"),
      [{ text: "OK" }],
      { type: "error" },
    );

    // Arriving snapshot later must NOT auto-trigger share
    await act(async () => {
      rerender(
        <ShareExportModal
          {...defaultProps}
          snapshotUri="data:image/png;base64,arrived"
          onRefreshSnapshot={onRefreshSnapshot}
        />,
      );
    });

    expect(shareService.shareSnapshotImage).not.toHaveBeenCalled();
    alertSpy.mockRestore();
  });

  it("shares compound details when details button is tapped", async () => {
    const { getByTestId } = render(<ShareExportModal {...defaultProps} />);

    const shareDetailsBtn = getByTestId("action-share-details");
    await act(async () => {
      fireEvent.press(shareDetailsBtn);
    });

    expect(shareService.shareCompoundDetails).toHaveBeenCalledWith(
      sampleMolecule,
    );
    expect(mockTriggerSuccessHaptic).toHaveBeenCalled();
  });

  it("shares PubChem link directly", async () => {
    const { getByTestId } = render(<ShareExportModal {...defaultProps} />);

    const sharePubChemBtn = getByTestId("action-share-pubchem");
    await act(async () => {
      fireEvent.press(sharePubChemBtn);
    });

    expect(shareService.sharePubChemLink).toHaveBeenCalledWith(sampleMolecule);
  });

  it("shares name and formula directly", async () => {
    const { getByTestId } = render(<ShareExportModal {...defaultProps} />);

    const shareFormulaBtn = getByTestId("action-share-formula");
    await act(async () => {
      fireEvent.press(shareFormulaBtn);
    });

    expect(shareService.shareNameAndFormula).toHaveBeenCalledWith(
      sampleMolecule,
    );
  });

  it("renders clean snapshot preview without reload button when snapshot is available", () => {
    const { getByTestId, queryByTestId } = render(
      <ShareExportModal {...defaultProps} />,
    );

    expect(getByTestId("snapshot-preview-image")).toBeTruthy();
    expect(queryByTestId("retake-snapshot-button")).toBeNull();
  });

  it("allows capturing snapshot via placeholder button if no snapshot exists", () => {
    const onRefreshSnapshot = jest.fn();
    const { getByTestId } = render(
      <ShareExportModal
        {...defaultProps}
        snapshotUri={null}
        isCapturingSnapshot={false}
        onRefreshSnapshot={onRefreshSnapshot}
      />,
    );

    const captureBtn = getByTestId("capture-snapshot-button");
    fireEvent.press(captureBtn);

    expect(onRefreshSnapshot).toHaveBeenCalled();
    expect(mockTriggerSelectionHaptic).toHaveBeenCalled();
  });

  it("triggers onCaptureFullSnapshot on-demand when tapping share snapshot", async () => {
    const onCaptureFullSnapshot = jest
      .fn()
      .mockResolvedValue("data:image/png;base64,1440p-full-image");

    const { getByTestId } = render(
      <ShareExportModal
        {...defaultProps}
        onCaptureFullSnapshot={onCaptureFullSnapshot}
      />,
    );

    const shareBtn = getByTestId("action-share-snapshot");
    await act(async () => {
      fireEvent.press(shareBtn);
    });

    expect(onCaptureFullSnapshot).toHaveBeenCalledTimes(1);
    expect(shareService.shareSnapshotImage).toHaveBeenCalledWith(
      "data:image/png;base64,1440p-full-image",
      sampleMolecule.name,
    );
  });

  it("calls onResetSnapshot when visible becomes false or on unmount", () => {
    const onResetSnapshot = jest.fn();
    const { rerender, unmount } = render(
      <ShareExportModal
        {...defaultProps}
        visible={true}
        onResetSnapshot={onResetSnapshot}
      />,
    );

    rerender(
      <ShareExportModal
        {...defaultProps}
        visible={false}
        onResetSnapshot={onResetSnapshot}
      />,
    );
    expect(onResetSnapshot).toHaveBeenCalled();

    onResetSnapshot.mockClear();
    unmount();
    expect(onResetSnapshot).toHaveBeenCalled();
  });

  it("shows an error alert when onCaptureFullSnapshot returns null and snapshotUri is null", async () => {
    const alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const onCaptureFullSnapshot = jest.fn().mockResolvedValue(null);

    const { getByTestId } = render(
      <ShareExportModal
        {...defaultProps}
        snapshotUri={null}
        onCaptureFullSnapshot={onCaptureFullSnapshot}
      />,
    );

    await act(async () => {
      fireEvent.press(getByTestId("action-share-snapshot"));
    });

    expect(alertSpy).toHaveBeenCalledWith(
      "Snapshot Unavailable",
      expect.stringContaining("Could not capture"),
      [{ text: "OK" }],
      { type: "error" },
    );
    alertSpy.mockRestore();
  });

  it("shows an error alert when onCaptureFullSnapshot rejects", async () => {
    const alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const onCaptureFullSnapshot = jest
      .fn()
      .mockRejectedValue(new Error("capture boom"));

    const { getByTestId } = render(
      <ShareExportModal
        {...defaultProps}
        onCaptureFullSnapshot={onCaptureFullSnapshot}
      />,
    );

    await act(async () => {
      fireEvent.press(getByTestId("action-share-snapshot"));
    });

    expect(alertSpy).toHaveBeenCalledWith(
      "Share Failed",
      expect.stringContaining("3D snapshot"),
      [{ text: "OK" }],
      { type: "error" },
    );
    alertSpy.mockRestore();
  });

  it("shows error alerts when shareService methods return false", async () => {
    const alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    (shareService.shareSnapshotImage as jest.Mock).mockResolvedValueOnce(false);
    (shareService.shareCompoundDetails as jest.Mock).mockResolvedValueOnce(
      false,
    );
    (shareService.sharePubChemLink as jest.Mock).mockResolvedValueOnce(false);
    (shareService.shareNameAndFormula as jest.Mock).mockResolvedValueOnce(
      false,
    );

    const { getByTestId } = render(<ShareExportModal {...defaultProps} />);

    await act(async () => {
      fireEvent.press(getByTestId("action-share-snapshot"));
    });
    await act(async () => {
      fireEvent.press(getByTestId("action-share-details"));
    });
    await act(async () => {
      fireEvent.press(getByTestId("action-share-pubchem"));
    });
    await act(async () => {
      fireEvent.press(getByTestId("action-share-formula"));
    });

    expect(alertSpy).toHaveBeenCalledTimes(4);
    alertSpy.mockRestore();
  });
});
